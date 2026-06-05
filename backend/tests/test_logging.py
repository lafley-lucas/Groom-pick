"""Logging tests (STAGE 2 step ⑨, PRD §10 step 9 / §11 gate ④). Network-free.

Covers:
  * app.services.analytics.log_event — closed event_type set, A5 meta safety (rejects an
    image / observation text / PII-shaped meta), and that a row carries only safe metadata.
  * POST /api/feedback — C1 two separate booleans persisted on the Scan, device-scoped 404,
    idempotent partial re-submit, and the A5 negative-check on the analytics row.
  * POST /api/quest/{id}/guide-viewed — stamps once (idempotent), device-scoped 404, event.
  * POST /api/nps — valid rating logs, out-of-range -> 400.
"""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from tests.conftest import file_backed_db
from app.db import get_session
from app.main import create_app
from app.models.analytics import AnalyticsEvent
from app.models.quest import Quest
from app.models.scan import Scan
from app.models.taxonomy import Axis, Sector
from app.models.user import User
from app.services.analytics import EVENT_TYPES, log_event


# --- analytics service (unit) ------------------------------------------------------


def _user(session, device_id="u-analytics") -> User:
    user = User(device_id=device_id)
    session.add(user)
    session.flush()
    return user


def test_log_event_rejects_unknown_event_type():
    with file_backed_db() as (_override, factory):
        s = factory()
        try:
            user = _user(s)
            with pytest.raises(ValueError):
                log_event(s, event_type="not_a_real_event", user_id=user.id)
        finally:
            s.close()


def test_log_event_accepts_each_known_type():
    with file_backed_db() as (_override, factory):
        s = factory()
        try:
            user = _user(s)
            for et in EVENT_TYPES:
                ev = log_event(s, event_type=et, user_id=user.id)
                assert ev.event_type == et
        finally:
            s.close()


def test_log_event_rejects_image_or_obs_meta():
    """A5: a careless caller cannot smuggle an image, observation text, or PII into meta."""
    with file_backed_db() as (_override, factory):
        s = factory()
        try:
            user = _user(s)
            for bad in (
                {"image_b64": "AAAA"},
                {"observations": "your eyebrows are tidy"},
                {"ip": "1.2.3.4"},
                {"device_id": "u-analytics"},
                {"note": "x" * 200},          # long free text rejected
                {"nested": {"a": 1}},         # nested blob rejected
            ):
                with pytest.raises(ValueError):
                    log_event(
                        s, event_type="feedback_submitted", user_id=user.id, meta=bad
                    )
        finally:
            s.close()


def test_log_event_row_carries_only_safe_metadata():
    with file_backed_db() as (_override, factory):
        s = factory()
        try:
            user = _user(s)
            ev = log_event(
                s,
                event_type="nps_submitted",
                user_id=user.id,
                meta={"rating": 8},
            )
            assert ev.meta == {"rating": 8}
            assert ev.scan_id is None and ev.quest_id is None and ev.axis is None
            assert ev.user_id == user.id
        finally:
            s.close()


# --- endpoints (integration) -------------------------------------------------------


@pytest.fixture
def client_and_factory(monkeypatch):
    monkeypatch.setenv("SHARE_SIGNING_SECRET", "test-logging-secret")
    from app.config import get_settings

    get_settings.cache_clear()
    with file_backed_db() as (override, factory):
        app = create_app()
        app.dependency_overrides[get_session] = override
        try:
            yield TestClient(app), factory
        finally:
            app.dependency_overrides.clear()
    get_settings.cache_clear()


def _seed_user_and_scan(factory, device_id: str) -> str:
    s = factory()
    try:
        user = User(device_id=device_id)
        s.add(user)
        s.flush()
        scan = Scan(
            user_id=user.id,
            is_face_visible=True,
            lighting_note="",
            partial_occlusion="",
            prompt_version="v2.2.0",
            eyebrow_score=70,
            eyebrow_obs="tidy",
            skin_score=60,
            overall_note="",
            created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        )
        s.add(scan)
        s.commit()
        return scan.id
    finally:
        s.close()


def _seed_user_and_quest(factory, device_id: str) -> str:
    s = factory()
    try:
        sector = Sector(code="face", display_name="Face")
        s.add(sector)
        s.flush()
        axis = Axis(
            sector_id=sector.id,
            code="eyebrow",
            display_name="Eyebrow",
            is_validated=True,
        )
        s.add(axis)
        user = User(device_id=device_id)
        s.add(user)
        s.flush()
        quest = Quest(user_id=user.id, axis_id=axis.id, type="instant", status="open")
        s.add(quest)
        s.commit()
        return quest.id
    finally:
        s.close()


def _seed_user(factory, device_id: str) -> None:
    """A bare user (no scan/quest) — for NPS, which now refuses to mint a user (H2)."""
    s = factory()
    try:
        s.add(User(device_id=device_id))
        s.commit()
    finally:
        s.close()


def _events(factory, event_type: str) -> list[AnalyticsEvent]:
    s = factory()
    try:
        return (
            s.query(AnalyticsEvent)
            .filter(AnalyticsEvent.event_type == event_type)
            .all()
        )
    finally:
        s.close()


# --- feedback ---


def test_feedback_persists_both_booleans_separately(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-fb"
    scan_id = _seed_user_and_scan(factory, device_id)

    resp = client.post(
        "/api/feedback",
        json={"scan_id": scan_id, "felt_score_ok": False, "felt_obs_ok": True},
        headers={"X-Device-Id": device_id},
    )
    assert resp.status_code == 200
    body = resp.json()
    # C1: two separate booleans, not collapsed.
    assert body["felt_score_ok"] is False
    assert body["felt_obs_ok"] is True

    s = factory()
    try:
        row = s.query(Scan).filter(Scan.id == scan_id).one()
        assert row.felt_score_ok is False
        assert row.felt_obs_ok is True
    finally:
        s.close()


def test_feedback_partial_then_idempotent_update(client_and_factory):
    """C5: re-submitting updates the SAME scan row, never double-counts. A None leaves the
    earlier answer untouched (partial feedback)."""
    client, factory = client_and_factory
    device_id = "dev-fb-partial"
    scan_id = _seed_user_and_scan(factory, device_id)

    # First: only felt_obs_ok.
    r1 = client.post(
        "/api/feedback",
        json={"scan_id": scan_id, "felt_obs_ok": True},
        headers={"X-Device-Id": device_id},
    )
    assert r1.status_code == 200
    assert r1.json()["felt_obs_ok"] is True
    assert r1.json()["felt_score_ok"] is None

    # Second: only felt_score_ok — must NOT clobber the earlier felt_obs_ok.
    r2 = client.post(
        "/api/feedback",
        json={"scan_id": scan_id, "felt_score_ok": True},
        headers={"X-Device-Id": device_id},
    )
    assert r2.status_code == 200
    assert r2.json()["felt_obs_ok"] is True
    assert r2.json()["felt_score_ok"] is True

    # Exactly one Scan row; the event fired only when felt_obs_ok was provided (first call).
    assert len(_events(factory, "feedback_submitted")) == 1


def test_feedback_obs_resubmit_logs_event_once(client_and_factory):
    """H1/C5: re-submitting (or flipping) felt_obs_ok must NOT append extra feedback_submitted
    rows — the gate-(c) signal counts once per scan and can't be self-inflated."""
    client, factory = client_and_factory
    device_id = "dev-fb-resubmit"
    scan_id = _seed_user_and_scan(factory, device_id)

    for value in (True, False, True):  # answer, then flip twice
        r = client.post(
            "/api/feedback",
            json={"scan_id": scan_id, "felt_obs_ok": value},
            headers={"X-Device-Id": device_id},
        )
        assert r.status_code == 200

    # The Scan row reflects the latest answer, but only ONE event was ever logged.
    assert len(_events(factory, "feedback_submitted")) == 1


def test_feedback_device_scoped_404(client_and_factory):
    client, factory = client_and_factory
    scan_id = _seed_user_and_scan(factory, "dev-fb-owner")
    resp = client.post(
        "/api/feedback",
        json={"scan_id": scan_id, "felt_obs_ok": True},
        headers={"X-Device-Id": "dev-fb-attacker"},
    )
    assert resp.status_code == 404
    assert resp.json()["error"] == "scan_not_found"


def test_feedback_event_has_no_image_or_obs_text(client_and_factory):
    """A5: the analytics row carries only the two booleans — no obs text, no image, no PII."""
    client, factory = client_and_factory
    device_id = "dev-fb-a5"
    scan_id = _seed_user_and_scan(factory, device_id)
    client.post(
        "/api/feedback",
        json={"scan_id": scan_id, "felt_obs_ok": True, "felt_score_ok": False},
        headers={"X-Device-Id": device_id},
    )
    rows = _events(factory, "feedback_submitted")
    assert len(rows) == 1
    ev = rows[0]
    # only the safe flags
    assert ev.meta == {"felt_score_ok": False, "felt_obs_ok": True}
    # negative-check the serialized row: the seeded obs text "tidy" must NOT be anywhere.
    import json

    flat = json.dumps(
        {
            "event_type": ev.event_type,
            "scan_id": ev.scan_id,
            "quest_id": ev.quest_id,
            "axis": ev.axis,
            "meta": ev.meta,
        }
    )
    assert "tidy" not in flat
    assert "image" not in flat
    assert device_id not in flat


# --- guide-viewed ---


def test_guide_viewed_stamps_once(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-guide"
    quest_id = _seed_user_and_quest(factory, device_id)

    r1 = client.post(
        f"/api/quest/{quest_id}/guide-viewed", headers={"X-Device-Id": device_id}
    )
    assert r1.status_code == 200
    assert r1.json() == {"guide_viewed": True}

    s = factory()
    try:
        first_ts = s.query(Quest).filter(Quest.id == quest_id).one().guide_viewed_at
        assert first_ts is not None
    finally:
        s.close()

    # Idempotent — second view does not move the timestamp, fires no second event.
    r2 = client.post(
        f"/api/quest/{quest_id}/guide-viewed", headers={"X-Device-Id": device_id}
    )
    assert r2.status_code == 200

    s = factory()
    try:
        second_ts = s.query(Quest).filter(Quest.id == quest_id).one().guide_viewed_at
        assert second_ts == first_ts  # first view wins
    finally:
        s.close()

    events = _events(factory, "guide_viewed")
    assert len(events) == 1
    assert events[0].quest_id == quest_id
    assert events[0].axis == "eyebrow"


def test_guide_viewed_device_scoped_404(client_and_factory):
    client, factory = client_and_factory
    quest_id = _seed_user_and_quest(factory, "dev-guide-owner")
    resp = client.post(
        f"/api/quest/{quest_id}/guide-viewed",
        headers={"X-Device-Id": "dev-guide-attacker"},
    )
    assert resp.status_code == 404
    assert resp.json()["error"] == "quest_not_found"


def test_quest_completed_logged_once_on_repeat_complete(client_and_factory):
    """SF-1: completing the same quest twice (idempotent) must log quest_completed ONCE — else
    the gate-④ completion cohort is inflated."""
    client, factory = client_and_factory
    device_id = "dev-quest-done"
    quest_id = _seed_user_and_quest(factory, device_id)

    r1 = client.post(
        f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": device_id}
    )
    assert r1.status_code == 200
    r2 = client.post(
        f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": device_id}
    )
    assert r2.status_code == 200  # idempotent success, awards nothing

    events = _events(factory, "quest_completed")
    assert len(events) == 1
    assert events[0].quest_id == quest_id


# --- nps ---


def test_nps_valid_rating_logs(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-nps"
    _seed_user(factory, device_id)  # a real respondent already has a session
    resp = client.post(
        "/api/nps", json={"rating": 9}, headers={"X-Device-Id": device_id}
    )
    assert resp.status_code == 200
    assert resp.json() == {"ok": True}

    rows = _events(factory, "nps_submitted")
    assert len(rows) == 1
    assert rows[0].meta == {"rating": 9}


def test_nps_unknown_device_does_not_mint_user_404(client_and_factory):
    """H2: a rotating X-Device-Id must NOT create a throwaway user + ballot-stuff M1."""
    client, factory = client_and_factory
    resp = client.post(
        "/api/nps", json={"rating": 10}, headers={"X-Device-Id": "dev-nps-ghost"}
    )
    assert resp.status_code == 404
    # No user minted, no event logged.
    s = factory()
    try:
        assert s.query(User).filter(User.device_id == "dev-nps-ghost").first() is None
    finally:
        s.close()
    assert _events(factory, "nps_submitted") == []


@pytest.mark.parametrize("bad", [-1, 11, 100])
def test_nps_out_of_range_400(client_and_factory, bad):
    client, factory = client_and_factory
    resp = client.post(
        "/api/nps", json={"rating": bad}, headers={"X-Device-Id": "dev-nps-bad"}
    )
    assert resp.status_code == 400
    assert resp.json()["error"] == "rating_out_of_range"
    # nothing logged on a rejected rating
    assert _events(factory, "nps_submitted") == []
