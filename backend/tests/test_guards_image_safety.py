"""A5 negative-check: guard rejection paths never leak the image or observation text.

For each guard rejection (rate-limit 429, captcha 403, cost-cap 503) we assert:
  * the response body does NOT contain the base64 image;
  * nothing the guards logged contains the base64 image.

Constraint #9 / A5: rejection logging is metadata-only (key hash, code, count, date).
"""

from __future__ import annotations

import base64
import logging

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.config import get_settings
from app.db import Base, get_session
from app.guards import cost as cost_mod
from app.main import create_app

# A clearly-identifiable payload so a leak would be unmistakable in body or logs.
_IMG = base64.b64encode(b"SECRET-SELFIE-PIXELS-DO-NOT-LEAK" * 4).decode("ascii")


@pytest.fixture
def guard_log_capture(caplog):
    """Capture everything the guard loggers emit at DEBUG+ for leak inspection."""
    caplog.set_level(logging.DEBUG, logger="newlook_service")
    return caplog


def _build_app(monkeypatch, **env):
    monkeypatch.setenv("GUARDS_ENABLED", "true")
    monkeypatch.setenv("CAPTCHA_PROVIDER", "noop")
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    get_settings.cache_clear()

    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app = create_app()
    app.dependency_overrides[get_session] = _override
    return app, engine


def _assert_no_leak(resp, caplog):
    # Body must not echo the image.
    assert _IMG not in resp.text
    # Logs must not contain the image (the whole point of A5).
    joined = "\n".join(r.getMessage() for r in caplog.records)
    assert _IMG not in joined
    # And no raw record args should smuggle it either.
    for rec in caplog.records:
        assert _IMG not in str(rec.args)


def test_rate_limit_rejection_has_no_image(monkeypatch, guard_log_capture):
    app, engine = _build_app(
        monkeypatch,
        TRUST_FORWARDED_FOR="true",
        RATELIMIT_PER_SESSION_PER_DAY="1",
        RATELIMIT_PER_IP_PER_DAY="1000",
    )
    try:
        client = TestClient(app)
        hdr = {"X-Device-Id": "dev-a5", "X-Forwarded-For": "5.5.5.5"}
        body = {"image": _IMG, "media_type": "image/jpeg"}
        assert client.post("/api/scan", json=body, headers=hdr).status_code == 200
        resp = client.post("/api/scan", json=body, headers=hdr)
        assert resp.status_code == 429
        _assert_no_leak(resp, guard_log_capture)
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        get_settings.cache_clear()


def test_captcha_rejection_has_no_image(monkeypatch, guard_log_capture):
    from app.guards import captcha as captcha_mod
    from app.guards import deps as deps_mod
    from app.guards.captcha import CaptchaError

    class _Reject:
        provider = "test-reject"

        def verify(self, token):
            raise CaptchaError(self.provider)

    app, engine = _build_app(monkeypatch)
    monkeypatch.setattr(captcha_mod, "build_captcha_verifier", lambda p: _Reject())
    monkeypatch.setattr(deps_mod, "build_captcha_verifier", lambda p: _Reject())
    try:
        client = TestClient(app)
        resp = client.post(
            "/api/scan",
            json={"image": _IMG, "media_type": "image/jpeg"},
            headers={"X-Device-Id": "dev-a5b"},
        )
        assert resp.status_code == 403
        _assert_no_leak(resp, guard_log_capture)
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        get_settings.cache_clear()


def test_cost_cap_rejection_has_no_image(monkeypatch, guard_log_capture):
    app, engine = _build_app(
        monkeypatch,
        RATELIMIT_PER_SESSION_PER_DAY="1000",
        RATELIMIT_PER_IP_PER_DAY="1000",
        COST_PER_SCAN_USD_ESTIMATE="10.0",
        COST_ALARM_DAILY_USD="5.0",
        COST_CAP_HARD_MULTIPLIER="1.0",  # hard cap == alarm == $5; first scan ($10) trips next
    )
    # Silence the real sink (it would emit on the first scan); we only care about leaks.
    monkeypatch.setattr(cost_mod.LogAlarmSink, "emit", lambda self, alarm: None)
    try:
        client = TestClient(app)
        body = {"image": _IMG, "media_type": "image/jpeg"}
        hdr = {"X-Device-Id": "dev-a5c"}
        # First scan records $10 >= $5 hard cap; second request's pre-check blocks.
        assert client.post("/api/scan", json=body, headers=hdr).status_code == 200
        resp = client.post("/api/scan", json=body, headers=hdr)
        assert resp.status_code == 503
        assert resp.json() == {"error": "cost_cap_exceeded"}
        _assert_no_leak(resp, guard_log_capture)
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        get_settings.cache_clear()
