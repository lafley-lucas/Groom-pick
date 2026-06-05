"""S-Mode entry tests (STAGE 2 step ③, §9.3 / §9-A). ZERO network.

Covers:
  * POST /api/session records entry_mode (and optional entry_path) on an anonymous User;
  * X-Device-Id upsert is idempotent — same device, two calls, one row, latest values;
  * entry_path arriving on a second call does not clobber when omitted;
  * a None entry_path never clears an already-recorded value;
  * missing X-Device-Id -> 400; bad enum -> 422.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base, get_session
from app.main import create_app
from app.models.user import User


@pytest.fixture
def client():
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
    try:
        yield TestClient(app), TestingSession
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def test_session_records_entry_mode_and_path(client):
    c, Session = client
    resp = c.post(
        "/api/session",
        headers={"X-Device-Id": "dev-s1"},
        json={"entry_mode": "unsure", "entry_path": "selfie"},
    )
    assert resp.status_code == 200
    assert resp.json() == {"entry_mode": "unsure", "entry_path": "selfie"}

    s = Session()
    u = s.scalar(select(User).where(User.device_id == "dev-s1"))
    assert u is not None
    assert u.entry_mode == "unsure"
    assert u.entry_path == "selfie"


def test_session_upsert_is_idempotent(client):
    c, Session = client
    # first call: S-Mode only (no path yet)
    c.post(
        "/api/session",
        headers={"X-Device-Id": "dev-s2"},
        json={"entry_mode": "unsure"},
    )
    # second call: method chosen
    resp = c.post(
        "/api/session",
        headers={"X-Device-Id": "dev-s2"},
        json={"entry_mode": "unsure", "entry_path": "intake"},
    )
    assert resp.json() == {"entry_mode": "unsure", "entry_path": "intake"}

    s = Session()
    # exactly one row for the device id
    count = s.scalar(select(func.count()).select_from(User).where(User.device_id == "dev-s2"))
    assert count == 1


def test_session_omitted_path_does_not_clear_existing(client):
    c, Session = client
    c.post(
        "/api/session",
        headers={"X-Device-Id": "dev-s3"},
        json={"entry_mode": "unsure", "entry_path": "selfie"},
    )
    # a later call that omits entry_path must NOT wipe the recorded "selfie"
    c.post(
        "/api/session",
        headers={"X-Device-Id": "dev-s3"},
        json={"entry_mode": "browse"},
    )
    s = Session()
    u = s.scalar(select(User).where(User.device_id == "dev-s3"))
    assert u.entry_mode == "browse"  # updated
    assert u.entry_path == "selfie"  # preserved


def test_session_browse_mode(client):
    c, _ = client
    resp = c.post(
        "/api/session",
        headers={"X-Device-Id": "dev-s4"},
        json={"entry_mode": "browse"},
    )
    assert resp.status_code == 200
    assert resp.json()["entry_mode"] == "browse"
    assert resp.json()["entry_path"] is None


def test_session_requires_device_id(client):
    c, _ = client
    resp = c.post("/api/session", json={"entry_mode": "unsure"})
    assert resp.status_code == 400
    assert resp.json() == {"error": "missing_device_id"}


@pytest.mark.parametrize(
    "bad_body",
    [
        {"entry_mode": "whatever"},  # not in whitelist
        {"entry_mode": "unsure", "entry_path": "video"},  # bad path
        {},  # missing required entry_mode
    ],
)
def test_session_rejects_bad_enum(client, bad_body):
    c, _ = client
    resp = c.post("/api/session", headers={"X-Device-Id": "dev-bad"}, json=bad_body)
    assert resp.status_code == 422
