"""Share-card signing core (STAGE 2 step ⑧, PRD §6.3 / §10 step 8, redteam B5).

A share card is the user's "개선 자랑" (improvement brag) — and ONLY an improvement brag.
It is a signed, opaque token that anyone can open via GET /api/share/{token}; the HMAC
signature is what defeats a fabricated/edited card (B5: "원본 검증"). A token whose body has
been tampered with — e.g. someone hand-edits a band transition or invents a level — fails
verification and is rejected.

What the card is allowed to carry (M5 / §6.3 — "공유 카드는 변화량·레벨·signal 델타만"):
  * per-axis BAND-LABEL transitions (band_before -> band_after + direction + improvement),
  * level + level_name (the growth-journey stage),
  * an issued-at date,
  * kind == "before_after".

What it must NEVER carry (hard constraints, enforced by build_share_payload below):
  * an absolute score (#1/M5 — no score_before/after, no total_score),
  * an image / base64 (#9/A5),
  * PII — no device_id, no raw IP, no user id (#9/A5),
  * any cross-user / leaderboard data (#6 — comparison is only with your own past).

Deterministic, no LLM (B2). The signing is plain HMAC-SHA256 over canonical JSON.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from typing import Optional

from app.models.scan import Scan
from app.models.user import User
from app.services.before_after import BeforeAfter
from app.services.levels import level_name
from app.models._mixins import utcnow

SHARE_KIND = "before_after"


def _b64url(raw: bytes) -> str:
    """URL-safe base64 without padding (so the token is clean in a query string)."""
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(s: str) -> bytes:
    """Inverse of _b64url. Re-pads before decoding."""
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def _canonical(payload: dict) -> str:
    """Canonical JSON: sorted keys + no whitespace, so the bytes that get signed are stable
    regardless of dict insertion order. The SAME function is used to sign and to verify."""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"))


def build_share_payload(
    scan: Scan,
    before_after: BeforeAfter,
    user: User,
    *,
    issued_at: Optional[str] = None,
) -> dict:
    """Assemble the SHAREABLE payload for a card (band deltas + level + date ONLY).

    Reuses the already-computed `before_after` (no recomputation, 얇은 코드). We copy ONLY
    the band-label fields off each AxisDelta — `score_before`/`score_after` on the dataclass
    are deliberately DROPPED here (M5/§6.3: an absolute score may never enter a share card).
    `issued_at` is an ISO date string (caller-supplied for determinism in tests; defaults to
    today, UTC). The payload is the exact dict that gets signed and later round-tripped to the
    viewer, so it must contain nothing that isn't safe to show a stranger.
    """
    issued = issued_at if issued_at is not None else utcnow().date().isoformat()
    return {
        "kind": SHARE_KIND,
        "issued_at": issued,
        "level": user.level,
        "level_name": level_name(user.level),
        # C2: a card only exists when comparable (the endpoint gates on this), but we carry
        # the flag so a viewer's UI can't mistake it for a non-comparable read.
        "comparable": before_after.comparable,
        "axes": [
            {
                "axis": d.axis,
                "band_before": d.band_before,
                "band_after": d.band_after,
                "direction": d.direction,  # "up" | "same" | "down"
                "improvement": d.improvement,
                # NOTE: score_before/score_after are intentionally NOT included (M5/§6.3).
            }
            for d in before_after.axes
        ],
    }


def sign_payload(payload: dict, secret: str) -> str:
    """Sign a payload -> opaque token "<b64url(body)>.<b64url(hmac)>".

    The body is canonical JSON so the signature is reproducible. The secret is the
    server-only HMAC key (config.share_signing_secret, A4 env-driven); it never leaves the
    server and is never embedded in the token.
    """
    body = _canonical(payload).encode("utf-8")
    mac = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).digest()
    return f"{_b64url(body)}.{_b64url(mac)}"


def verify_token(token: str, secret: str) -> Optional[dict]:
    """Verify a token and return its payload, or None if it is forged/tampered/malformed.

    Recomputes the HMAC over the decoded body and compares with hmac.compare_digest
    (constant-time, no timing oracle). ANY failure — bad shape, bad base64, bad JSON, or a
    signature mismatch — returns None; the caller turns that into a 404 without revealing
    which check failed (B5: don't help a forger). This is the read-side "원본 검증".
    """
    if not token or token.count(".") != 1:
        return None
    body_part, sig_part = token.split(".", 1)
    try:
        body = _b64url_decode(body_part)
        provided_mac = _b64url_decode(sig_part)
    except (ValueError, base64.binascii.Error):  # type: ignore[attr-defined]
        return None

    expected_mac = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).digest()
    if not hmac.compare_digest(provided_mac, expected_mac):
        return None

    try:
        payload = json.loads(body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(payload, dict):
        return None
    return payload
