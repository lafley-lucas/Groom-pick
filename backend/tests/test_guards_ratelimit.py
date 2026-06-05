"""Rate-limit guard tests (B3 / G2). ZERO network: VISION_CLIENT=mock.

Asserts:
  * session budget: 6th call same X-Device-Id -> 429.
  * IP budget: 21st call same IP, rotating device ids -> 429.
  * daily rollover: a new UTC day resets both counters.
  * guards OFF (GUARDS_ENABLED=false): unlimited.
  * no X-Device-Id on /api/scan -> 400 (a scan must attach to a user; the lenient IP-only
    path is for onboarding writes, NOT the scan route).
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
from tests.conftest import file_backed_db

_IMG = base64.b64encode(b"not-a-real-image").decode("ascii")


@pytest.fixture
def guarded(monkeypatch):
    """TestClient with guards ON, bound to a fresh in-memory migrated DB.

    Yields (client, ctl) where ctl lets a test pin "today" to force day rollover.
    """
    monkeypatch.setenv("GUARDS_ENABLED", "true")
    monkeypatch.setenv("CAPTCHA_PROVIDER", "noop")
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

    # Controllable "today" so the rollover test doesn't depend on the wall clock.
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


def _scan(client: TestClient, *, device: str | None = None, ip: str = "1.2.3.4"):
    headers = {"X-Forwarded-For": ip}
    if device is not None:
        headers["X-Device-Id"] = device
    return client.post(
        "/api/scan",
        json={"image": _IMG, "media_type": "image/jpeg"},
        headers=headers,
    )


def test_session_sixth_call_is_rate_limited(guarded, monkeypatch):
    monkeypatch.setenv("TRUST_FORWARDED_FOR", "true")  # so each test pins its own IP
    get_settings.cache_clear()
    client, _ = guarded

    # 5 allowed (session limit = 5/day), each from a unique IP so the IP cap (20) is not
    # the thing that trips.
    for i in range(5):
        r = _scan(client, device="dev-A", ip=f"10.0.0.{i}")
        assert r.status_code == 200, r.text

    r = _scan(client, device="dev-A", ip="10.0.0.99")
    assert r.status_code == 429
    assert r.json() == {"error": "rate_limited"}


def test_ip_twenty_first_call_is_rate_limited(guarded, monkeypatch):
    monkeypatch.setenv("TRUST_FORWARDED_FOR", "true")
    get_settings.cache_clear()
    client, _ = guarded

    # Rotate device ids so the session cap (5) never trips; IP is constant.
    for i in range(20):
        r = _scan(client, device=f"dev-{i}", ip="9.9.9.9")
        assert r.status_code == 200, f"call {i}: {r.text}"

    r = _scan(client, device="dev-21", ip="9.9.9.9")
    assert r.status_code == 429
    assert r.json() == {"error": "rate_limited"}


def test_daily_rollover_resets_counters(guarded, monkeypatch):
    monkeypatch.setenv("TRUST_FORWARDED_FOR", "true")
    get_settings.cache_clear()
    client, today = guarded

    for i in range(5):
        assert _scan(client, device="dev-roll", ip=f"7.0.0.{i}").status_code == 200
    assert _scan(client, device="dev-roll", ip="7.0.0.99").status_code == 429

    # New UTC day -> fresh window -> allowed again.
    today["value"] = date(2026, 5, 31)
    assert _scan(client, device="dev-roll", ip="7.0.0.100").status_code == 200


def test_guards_off_is_unlimited(monkeypatch):
    # Intent: with guards OFF the rate-limit gate never throttles. Stub the engine (this
    # test is about the GUARD, not engine behavior) and bind a migrated file-backed DB so
    # the 25-call loop is deterministic and isolated from suite-ordering state.
    import app.main as main_module
    from newlook_engine import AxisResult, ScanResult
    from newlook_engine.engine import AnalyzeOutcome

    async def _fake(image_b64, media_type, **kw):
        return AnalyzeOutcome(
            result=ScanResult(
                is_face_visible=True,
                eyebrow=AxisResult(score=60, observations="a", quest="b"),
                skin=AxisResult(score=50, observations="c", quest="d"),
            ),
            prompt_version="vtest",
            model="mock",
        )

    monkeypatch.setenv("GUARDS_ENABLED", "false")
    get_settings.cache_clear()
    monkeypatch.setattr(main_module, "analyze_selfie", _fake)
    with file_backed_db() as (override, _SessionFactory):
        app = create_app()
        app.dependency_overrides[get_session] = override
        client = TestClient(app)
        try:
            # Well past both limits; with guards off none of this touches the counter tables.
            for _ in range(25):
                r = client.post(
                    "/api/scan",
                    json={"image": _IMG, "media_type": "image/jpeg"},
                    headers={"X-Device-Id": "dev-off"},
                )
                assert r.status_code == 200, r.text
        finally:
            app.dependency_overrides.clear()
            get_settings.cache_clear()


def test_no_device_id_on_scan_is_rejected(guarded, monkeypatch):
    """On /api/scan a missing X-Device-Id is rejected (a scan must attach to a user).

    This differs from the lenient IP-only path used for onboarding writes: the scan route
    cannot proceed anonymously because the derived Scan + mirrored score need a subject. The
    device check fires deterministically (400 missing_device_id) so an attacker cannot run a
    scan with no identity at all.
    """
    monkeypatch.setenv("TRUST_FORWARDED_FOR", "true")
    get_settings.cache_clear()
    client, _ = guarded

    for i in range(3):
        r = _scan(client, device=None, ip="3.3.3.3")
        assert r.status_code == 400, f"call {i}: {r.text}"
        assert r.json() == {"error": "missing_device_id"}
