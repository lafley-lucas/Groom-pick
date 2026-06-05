"""Cost alarm + hard-cap tests (B3 / G4). ZERO network: VISION_CLIENT=mock.

Asserts:
  * crossing the soft threshold fires the AlarmSink exactly once (dedupe latch), and the
    request still succeeds (non-blocking alarm).
  * reaching the hard cap (alarm * multiplier) blocks further scans -> 503.

Thresholds are pushed low via env so a handful of scans cross them (A4: all from config).
"""

from __future__ import annotations

import base64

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

_IMG = base64.b64encode(b"not-a-real-image").decode("ascii")


@pytest.fixture
def cost_app(monkeypatch):
    """Guards on, IP/session limits raised out of the way, cost thresholds pushed low.

    cost_per_scan=$1, alarm=$3, multiplier=2 -> alarm at scan #3, hard cap at $6 (scan
    #6 blocked: 6 prior scans * $1 == $6 >= hard cap on the pre-check).
    Captures every AlarmSink.emit into a list.
    """
    monkeypatch.setenv("GUARDS_ENABLED", "true")
    monkeypatch.setenv("CAPTCHA_PROVIDER", "noop")
    # Keep rate limits from interfering with the cost test.
    monkeypatch.setenv("RATELIMIT_PER_SESSION_PER_DAY", "1000")
    monkeypatch.setenv("RATELIMIT_PER_IP_PER_DAY", "1000")
    monkeypatch.setenv("COST_PER_SCAN_USD_ESTIMATE", "1.0")
    monkeypatch.setenv("COST_ALARM_DAILY_USD", "3.0")
    monkeypatch.setenv("COST_CAP_HARD_MULTIPLIER", "2.0")
    get_settings.cache_clear()

    alarms: list = []
    monkeypatch.setattr(
        cost_mod.LogAlarmSink, "emit", lambda self, alarm: alarms.append(alarm)
    )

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
    try:
        yield TestClient(app), alarms
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        get_settings.cache_clear()


def _scan(client: TestClient, device: str = "dev-cost"):
    return client.post(
        "/api/scan",
        json={"image": _IMG, "media_type": "image/jpeg"},
        headers={"X-Device-Id": device},
    )


def test_alarm_fires_once_then_suppressed(cost_app):
    client, alarms = cost_app

    # Scans 1,2: under $3 alarm. Scan 3: hits $3 -> alarm fires (non-blocking, 200).
    assert _scan(client).status_code == 200  # $1
    assert _scan(client).status_code == 200  # $2
    assert len(alarms) == 0
    assert _scan(client).status_code == 200  # $3 -> alarm
    assert len(alarms) == 1
    assert alarms[0].day_usd == pytest.approx(3.0)
    assert alarms[0].scan_count == 3

    # Scans 4,5 still under hard cap ($6); alarm must NOT re-fire (dedupe latch).
    assert _scan(client).status_code == 200  # $4
    assert _scan(client).status_code == 200  # $5
    assert len(alarms) == 1


def test_hard_cap_blocks_at_two_x(cost_app):
    client, alarms = cost_app

    # Drive up to $6 of recorded spend (6 successful scans). The 7th request's pre-check
    # sees 6 prior scans * $1 == $6 >= hard cap ($3 * 2) and blocks BEFORE the vision call.
    for i in range(6):
        assert _scan(client).status_code == 200, f"scan {i}"

    r = _scan(client)
    assert r.status_code == 503
    assert r.json() == {"error": "cost_cap_exceeded"}
