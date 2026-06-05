"""POST /api/axis/{axis}/notify tests (F4.4 locked-axis demand signal).

A LockedAxisCard tap registers interest in a not-yet-validated axis (shave/sideburn). The
COUNT of these rows is the demand signal that decides whether to build the locked axis.

Asserts:
  * a tap inserts one AxisNotifyRequest (device_id + axis + timestamp only — #9/A5),
  * idempotent per (device, axis): a re-tap is already_requested=True, NOT a second row,
  * a non-notifiable axis (skin/eyebrow/garbage) is rejected (400),
  * a missing device id -> 400 (anonymous session is required),
  * one analytics event is logged with the axis enum only (no device_id / PII leak).

ZERO network (VISION_CLIENT=mock from conftest); in-memory migrated DB.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base, get_session
from app.main import create_app
from app.models.analytics import AnalyticsEvent
from app.models.notify import AxisNotifyRequest
from app.models.user import User


@pytest.fixture
def client_and_factory():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    Factory = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override():
        s = Factory()
        try:
            yield s
        finally:
            s.close()

    app = create_app()
    app.dependency_overrides[get_session] = _override
    client = TestClient(app)
    try:
        yield client, Factory
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def _notify(client: TestClient, *, axis: str, device: str | None = "dev-n"):
    headers = {"X-Device-Id": device} if device is not None else {}
    return client.post(f"/api/axis/{axis}/notify", headers=headers)


def test_tap_inserts_one_request(client_and_factory):
    client, factory = client_and_factory
    r = _notify(client, axis="shave")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == {"axis": "shave", "already_requested": False}

    s = factory()
    try:
        rows = s.scalars(select(AxisNotifyRequest)).all()
        assert len(rows) == 1
        assert rows[0].device_id == "dev-n"
        assert rows[0].axis == "shave"
    finally:
        s.close()


def test_idempotent_per_device_axis(client_and_factory):
    client, factory = client_and_factory
    first = _notify(client, axis="shave")
    assert first.json()["already_requested"] is False
    second = _notify(client, axis="shave")
    assert second.status_code == 200
    assert second.json() == {"axis": "shave", "already_requested": True}

    s = factory()
    try:
        # Still exactly ONE row — demand can't be inflated by re-tapping.
        rows = s.scalars(
            select(AxisNotifyRequest).where(
                AxisNotifyRequest.device_id == "dev-n",
                AxisNotifyRequest.axis == "shave",
            )
        ).all()
        assert len(rows) == 1
    finally:
        s.close()


def test_different_axis_is_a_separate_row(client_and_factory):
    client, factory = client_and_factory
    assert _notify(client, axis="shave").status_code == 200
    assert _notify(client, axis="sideburn").status_code == 200
    s = factory()
    try:
        rows = s.scalars(
            select(AxisNotifyRequest).where(AxisNotifyRequest.device_id == "dev-n")
        ).all()
        assert {r.axis for r in rows} == {"shave", "sideburn"}
    finally:
        s.close()


@pytest.mark.parametrize("axis", ["skin", "eyebrow", "nose_hair", "garbage"])
def test_non_notifiable_axis_rejected(client_and_factory, axis):
    """Only LOCKED axes (shave/sideburn) are notifiable; a validated/unknown axis -> 400."""
    client, factory = client_and_factory
    r = _notify(client, axis=axis)
    assert r.status_code == 400
    assert r.json() == {"error": "axis_not_notifiable"}
    s = factory()
    try:
        assert s.scalars(select(AxisNotifyRequest)).all() == []
    finally:
        s.close()


def test_missing_device_id_rejected(client_and_factory):
    client, _ = client_and_factory
    r = _notify(client, axis="shave", device=None)
    assert r.status_code == 400
    assert r.json() == {"error": "missing_device_id"}


def test_analytics_event_logged_with_axis_only(client_and_factory):
    """When a User row exists, one axis_notify_requested event is logged — A5: axis enum
    only, no device_id, no image, no score in meta."""
    client, factory = client_and_factory
    # Create the User first so the event is attributable.
    s = factory()
    try:
        s.add(User(device_id="dev-n"))
        s.commit()
    finally:
        s.close()

    assert _notify(client, axis="shave").status_code == 200

    s = factory()
    try:
        events = s.scalars(
            select(AnalyticsEvent).where(
                AnalyticsEvent.event_type == "axis_notify_requested"
            )
        ).all()
        assert len(events) == 1
        assert events[0].axis == "shave"
        # A5: no device_id / image / score smuggled through meta.
        assert events[0].meta in (None, {})
    finally:
        s.close()
