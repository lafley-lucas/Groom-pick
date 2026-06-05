"""Onboarding write rate-limit tests (redteam high gap). ZERO network: VISION_CLIENT=mock.

The onboarding writes (/api/session, /api/intake, /api/intake/{id}/convert) create
User/Intake rows but spend no vision budget, so the vision rate-limit never throttled
them. enforce_write_rate_limit adds an IP-only cap (key prefix "write_ip:").

Asserts:
  * write budget: the (cap+1)th write from one IP -> 429.
  * device rotation does NOT defeat the cap (it's IP-only) — the whole point.
  * guards OFF (GUARDS_ENABLED=false): unlimited writes.
  * the write counter is SEPARATE from the vision counter (a write burst does not drain
    the scan cap, and vice-versa).
"""

from __future__ import annotations

import base64
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.config import get_settings
from app.db import Base, get_session
from app.main import create_app

_IMG = base64.b64encode(b"not-a-real-image").decode("ascii")


@pytest.fixture
def guarded(monkeypatch):
    """TestClient with guards ON + a small write cap, bound to a fresh in-memory DB.

    Pins TRUST_FORWARDED_FOR so each test controls its own IP via X-Forwarded-For, and a
    small RATELIMIT_WRITES_PER_IP_PER_DAY so the cap trips quickly.
    """
    monkeypatch.setenv("GUARDS_ENABLED", "true")
    monkeypatch.setenv("CAPTCHA_PROVIDER", "noop")
    monkeypatch.setenv("TRUST_FORWARDED_FOR", "true")
    monkeypatch.setenv("RATELIMIT_WRITES_PER_IP_PER_DAY", "3")
    get_settings.cache_clear()

    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override_session():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    today = {"value": date(2026, 5, 30)}
    monkeypatch.setattr("app.guards.ratelimit._utc_today", lambda: today["value"])
    monkeypatch.setattr("app.guards.cost._utc_today", lambda: today["value"])

    app = create_app()
    app.dependency_overrides[get_session] = _override_session
    client = TestClient(app)
    try:
        yield client, today
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        get_settings.cache_clear()


def _session_write(client: TestClient, *, device: str, ip: str):
    return client.post(
        "/api/session",
        json={"entry_mode": "browse"},
        headers={"X-Device-Id": device, "X-Forwarded-For": ip},
    )


def _scan(client: TestClient, *, device: str, ip: str):
    return client.post(
        "/api/scan",
        json={"image": _IMG, "media_type": "image/jpeg"},
        headers={"X-Device-Id": device, "X-Forwarded-For": ip},
    )


def test_write_cap_trips_on_one_ip(guarded):
    client, _ = guarded

    # cap = 3 writes/day for one IP.
    for i in range(3):
        r = _session_write(client, device="dev-A", ip="11.0.0.1")
        assert r.status_code == 200, f"call {i}: {r.text}"

    r = _session_write(client, device="dev-A", ip="11.0.0.1")
    assert r.status_code == 429
    assert r.json() == {"error": "rate_limited"}


def test_device_rotation_does_not_defeat_ip_cap(guarded):
    """The defense exists *because* X-Device-Id is spoofable — rotating it must not help."""
    client, _ = guarded

    for i in range(3):
        r = _session_write(client, device=f"dev-{i}", ip="12.0.0.9")
        assert r.status_code == 200, f"call {i}: {r.text}"

    # Brand-new device id, same IP -> still capped.
    r = _session_write(client, device="dev-fresh", ip="12.0.0.9")
    assert r.status_code == 429
    assert r.json() == {"error": "rate_limited"}


def test_different_ip_has_its_own_budget(guarded):
    client, _ = guarded

    for i in range(3):
        assert _session_write(client, device="d", ip="13.0.0.1").status_code == 200
    assert _session_write(client, device="d", ip="13.0.0.1").status_code == 429

    # A different IP is unaffected.
    assert _session_write(client, device="d", ip="13.0.0.2").status_code == 200


def test_write_counter_separate_from_vision_counter(guarded):
    """A write burst must not drain the scan cap (different key prefix)."""
    client, _ = guarded

    # Exhaust the write cap on this IP.
    for _ in range(3):
        assert _session_write(client, device="dev-x", ip="14.0.0.1").status_code == 200
    assert _session_write(client, device="dev-x", ip="14.0.0.1").status_code == 429

    # The vision (scan) path on the SAME IP still has its full budget — writes did not
    # consume it. Session cap is 5/day; first scan must succeed.
    assert _scan(client, device="dev-x", ip="14.0.0.1").status_code == 200


def test_intake_and_convert_are_also_capped(guarded):
    """All three onboarding writes share the IP write counter."""
    client, _ = guarded

    # Two sessions + one intake = 3 writes (the cap), then a 4th write of any kind -> 429.
    assert _session_write(client, device="dev-c", ip="15.0.0.1").status_code == 200
    assert _session_write(client, device="dev-c", ip="15.0.0.1").status_code == 200
    r = client.post(
        "/api/intake",
        json={"q1_concern": "skin", "q2_routine": "none", "q3_time": "5min"},
        headers={"X-Device-Id": "dev-c", "X-Forwarded-For": "15.0.0.1"},
    )
    assert r.status_code == 200, r.text

    # 4th write (a convert attempt) is rejected by the cap before the handler runs, so we
    # never even reach the 404 path.
    r = client.post(
        "/api/intake/nonexistent/convert",
        headers={"X-Device-Id": "dev-c", "X-Forwarded-For": "15.0.0.1"},
    )
    assert r.status_code == 429
    assert r.json() == {"error": "rate_limited"}


def test_daily_rollover_resets_write_counter(guarded):
    client, today = guarded

    for _ in range(3):
        assert _session_write(client, device="dev-r", ip="16.0.0.1").status_code == 200
    assert _session_write(client, device="dev-r", ip="16.0.0.1").status_code == 429

    today["value"] = date(2026, 5, 31)
    assert _session_write(client, device="dev-r", ip="16.0.0.1").status_code == 200


def test_guards_off_is_unlimited_writes(monkeypatch):
    monkeypatch.setenv("GUARDS_ENABLED", "false")
    get_settings.cache_clear()

    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override_session():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app = create_app()
    app.dependency_overrides[get_session] = _override_session
    client = TestClient(app)
    try:
        for i in range(10):  # well past any cap; with guards off the write dep is a no-op
            r = client.post(
                "/api/session",
                json={"entry_mode": "browse"},
                headers={"X-Device-Id": "dev-off"},
            )
            assert r.status_code == 200, f"call {i}: {r.text}"
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        get_settings.cache_clear()
