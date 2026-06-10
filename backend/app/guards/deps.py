"""FastAPI dependencies that wire the guards onto a route (B3, G2/G3/G5).

These are dependencies, NOT middleware: they attach only to the scan route, never to
/api/health. The master switch `guards_enabled` (config) short-circuits all of them to a
no-op so dev/CI can run without enforcement (default is True per B3).

Wiring order on the scan route (enforced by main.py): captcha -> rate limit -> hard-cap
pre-check -> vision call -> cost record. Captcha/rate-limit run BEFORE any vision spend.
"""

from __future__ import annotations

import logging

from fastapi import Depends, Header, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import get_session
from app.guards.captcha import CaptchaError, build_captcha_verifier
from app.guards.cost import CostCapExceeded, CostTracker, LogAlarmSink
from app.guards.ratelimit import (
    RateLimitExceeded,
    RateLimiter,
    SqliteRateLimitStore,
    hash_ip,
)

logger = logging.getLogger("newlook_service.guards")


def _client_ip(request: Request, settings: Settings) -> str:
    """Resolve the client IP. X-Forwarded-For is honored ONLY behind a trusted proxy
    (config flag), else it is spoofable. Falls back to a stable sentinel if unknown."""
    if settings.trust_forwarded_for:
        fwd = request.headers.get("x-forwarded-for")
        if fwd:
            # left-most entry is the original client
            return fwd.split(",")[0].strip()
    if request.client is not None:
        return request.client.host
    return "unknown"


async def verify_captcha(
    request: Request,
    x_captcha_token: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> None:
    """G3: captcha gate. noop provider passes even with no token. Failure -> 403."""
    if not settings.guards_enabled:
        return

    token = x_captcha_token
    if token is None:
        # Also accept the token from a JSON body field without consuming the stream for
        # the route handler (body() is cached by Starlette, so the handler still parses it).
        try:
            body = await request.json()
            if isinstance(body, dict):
                raw = body.get("captcha_token")
                token = raw if isinstance(raw, str) else None
        except Exception:  # noqa: BLE001 - missing/invalid body is fine; noop ignores token
            token = None

    verifier = build_captcha_verifier(settings.captcha_provider)
    try:
        # verify() may do a blocking siteverify round-trip (Turnstile); run it off the event
        # loop so a slow Cloudflare call never stalls other requests. noop returns instantly.
        await run_in_threadpool(verifier.verify, token)
    except CaptchaError as exc:
        # A5: log provider + code only, never the token or image.
        logger.warning("captcha rejected: provider=%s", exc.provider)
        raise HTTPException(status_code=403, detail={"error": "captcha_failed"}) from exc


async def enforce_rate_limit(
    request: Request,
    x_device_id: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_session),
) -> None:
    """G2: session 5/day + IP 20/day, before any vision call. Over budget -> 429.

    No X-Device-Id => lenient mode: skip the session check, apply the IP limit only
    (never reject solely for a missing header).
    """
    if not settings.guards_enabled:
        return

    limiter = RateLimiter(
        SqliteRateLimitStore(session),
        per_session_per_day=settings.ratelimit_per_session_per_day,
        per_ip_per_day=settings.ratelimit_per_ip_per_day,
    )
    try:
        if x_device_id:
            limiter.check_session(x_device_id)
        hashed = hash_ip(_client_ip(request, settings), settings.ratelimit_ip_salt)
        limiter.check_ip(hashed)
        session.commit()
    except RateLimitExceeded as exc:
        # Commit the increment that tripped the limit so the count keeps climbing, then
        # reject. A5: scope + limit only, no key/device/IP in the log.
        session.commit()
        logger.warning("rate limited: scope=%s limit=%d", exc.scope, exc.limit)
        raise HTTPException(status_code=429, detail={"error": "rate_limited"}) from exc


async def enforce_write_rate_limit(
    request: Request,
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_session),
) -> None:
    """IP-only write cap for onboarding routes (/api/session, /api/intake, .../convert).

    These create User/Intake rows but spend no vision budget, so the vision rate-limit
    never throttled them. The cap is IP-only on purpose: X-Device-Id is an anonymous,
    spoofable header, so a per-device cap is trivially defeated by rotating it — the IP is
    the real defense against bot row-bloat. Separate counter from the vision limit (key
    prefix `write_ip:`). Over budget -> 429.
    """
    if not settings.guards_enabled:
        return

    limiter = RateLimiter(
        SqliteRateLimitStore(session),
        per_session_per_day=settings.ratelimit_per_session_per_day,
        per_ip_per_day=settings.ratelimit_per_ip_per_day,
        writes_per_ip_per_day=settings.ratelimit_writes_per_ip_per_day,
    )
    try:
        hashed = hash_ip(_client_ip(request, settings), settings.ratelimit_ip_salt)
        limiter.check_write_ip(hashed)
        session.commit()
    except RateLimitExceeded as exc:
        # Commit the tripping increment so the count keeps climbing, then reject.
        # A5: scope + limit only, no key/device/IP in the log.
        session.commit()
        logger.warning("rate limited: scope=%s limit=%d", exc.scope, exc.limit)
        raise HTTPException(status_code=429, detail={"error": "rate_limited"}) from exc


def build_cost_tracker(
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_session),
) -> CostTracker:
    """Provides a CostTracker bound to the request session (LogAlarmSink default)."""
    return CostTracker(
        session,
        LogAlarmSink(),
        cost_per_scan_usd=settings.cost_per_scan_usd_estimate,
        alarm_daily_usd=settings.cost_alarm_daily_usd,
        hard_multiplier=settings.cost_cap_hard_multiplier,
    )


async def enforce_cost_cap(
    settings: Settings = Depends(get_settings),
    tracker: CostTracker = Depends(build_cost_tracker),
) -> CostTracker:
    """Pre-flight hard-cap check; returns the tracker so the route records the scan after
    a successful vision call. Hard cap reached -> 503 cost_cap_exceeded."""
    if not settings.guards_enabled:
        return tracker
    try:
        tracker.check_hard_cap()
    except CostCapExceeded as exc:
        logger.warning(
            "cost hard cap hit: day_usd=%.4f cap_usd=%.2f", exc.day_usd, exc.hard_cap_usd
        )
        raise HTTPException(
            status_code=503, detail={"error": "cost_cap_exceeded"}
        ) from exc
    return tracker
