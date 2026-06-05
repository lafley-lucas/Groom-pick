"""STAGE 2 step ⑦ endpoint tests — /api/checkin + /api/progress + level-up surfacing.

Network-free (VISION_CLIENT=mock); the scan goes through the REAL mock engine so the first
quest + cards are generated end-to-end, then the fun-loop endpoints are exercised directly.

Asserts:
  * /api/checkin happy path returns xp + streak + level (+name) and NO absolute score (§6.3);
  * a 2nd same-type check-in the same day -> already_done_today, xp_awarded=0, total unchanged;
  * unknown check-in type -> 400;
  * device scoping (a check-in attaches to the caller's device);
  * /api/progress returns total_score (allowed HERE) + collection + rewards;
  * a first scan grants the first_scan + first_eyebrow_quest 도감 cards;
  * the quest-complete response carries level/level_name/leveled_up.
"""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient

from tests.conftest import file_backed_db
from app.db import get_session
from app.main import create_app
from app.models.user import User
from app.seed import seed
from app.services.progress import XP_PER_CHECKIN

_FAKE_IMAGE_B64 = base64.b64encode(b"not-a-real-image").decode("ascii")


@pytest.fixture
def client_and_factory():
    with file_backed_db() as (override, factory):
        s = factory()
        try:
            seed(s)
        finally:
            s.close()
        app = create_app()
        app.dependency_overrides[get_session] = override
        try:
            yield TestClient(app), factory
        finally:
            app.dependency_overrides.clear()


def _scan(client: TestClient, device_id: str):
    return client.post(
        "/api/scan",
        json={"image": _FAKE_IMAGE_B64, "media_type": "image/jpeg"},
        headers={"X-Device-Id": device_id},
    )


def _checkin(client: TestClient, device_id: str, ctype: str):
    return client.post(
        "/api/checkin", json={"type": ctype}, headers={"X-Device-Id": device_id}
    )


def _progress(client: TestClient, device_id: str):
    return client.get("/api/progress", headers={"X-Device-Id": device_id})


# --- /api/checkin ----------------------------------------------------------


def test_checkin_happy_path_returns_xp_streak_level_no_score(client_and_factory):
    client, _factory = client_and_factory
    device_id = "dev-checkin"

    resp = _checkin(client, device_id, "wash")
    assert resp.status_code == 200
    body = resp.json()
    assert body["xp_awarded"] == XP_PER_CHECKIN
    assert body["total_xp"] == XP_PER_CHECKIN
    assert body["streak_days"] == 1
    assert body["already_done_today"] is False
    assert body["level"] >= 1
    assert isinstance(body["level_name"], str) and body["level_name"]
    # §6.3: the absolute groomed-state score is NEVER returned by the check-in route.
    assert "total_score" not in body
    # first ever check-in earns the 도감 card.
    assert any(c["code"] == "first_routine" for c in body["new_cards"])


def test_checkin_same_type_twice_same_day_is_capped(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-cap"

    first = _checkin(client, device_id, "wash").json()
    assert first["xp_awarded"] == XP_PER_CHECKIN

    second = _checkin(client, device_id, "wash").json()
    assert second["xp_awarded"] == 0
    assert second["already_done_today"] is True
    assert second["total_xp"] == XP_PER_CHECKIN  # unchanged — no farm
    assert second["new_cards"] == []  # no re-grant

    s = factory()
    try:
        user = s.query(User).filter(User.device_id == device_id).one()
        assert user.total_xp == XP_PER_CHECKIN
    finally:
        s.close()


def test_checkin_unknown_type_400(client_and_factory):
    client, _factory = client_and_factory
    resp = _checkin(client, "dev-bad", "not_a_real_type")
    assert resp.status_code == 400
    assert resp.json()["error"] == "unknown_checkin_type"


def test_checkin_is_device_scoped(client_and_factory):
    """Two devices accrue independent progress (no cross-user leakage, #6)."""
    client, _factory = client_and_factory
    a = _checkin(client, "dev-a", "wash").json()
    b = _checkin(client, "dev-b", "toner").json()
    assert a["total_xp"] == XP_PER_CHECKIN
    assert b["total_xp"] == XP_PER_CHECKIN
    # device-a doing wash must NOT have consumed device-b's wash cap.
    again_b = _checkin(client, "dev-b", "wash").json()
    assert again_b["xp_awarded"] == XP_PER_CHECKIN


# --- /api/progress ---------------------------------------------------------


def test_progress_returns_score_collection_rewards(client_and_factory):
    client, _factory = client_and_factory
    device_id = "dev-prog"
    _scan(client, device_id)  # mirrors a total_score + grants scan cards
    _checkin(client, device_id, "wash")

    resp = _progress(client, device_id)
    assert resp.status_code == 200
    body = resp.json()
    # §6.3: total_score is allowed HERE (and only here).
    assert "total_score" in body
    assert body["level"] >= 1
    assert isinstance(body["level_name"], str)
    codes = {c["code"] for c in body["collection"]}
    assert "first_scan" in codes
    assert "first_routine" in codes
    assert "rewards" in body
    assert "all_card_codes" in body
    # A5: the response never echoes the uploaded image.
    assert _FAKE_IMAGE_B64 not in resp.text


def test_progress_unknown_device_is_empty_not_error(client_and_factory):
    client, _factory = client_and_factory
    resp = _progress(client, "dev-never")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total_score"] == 0
    assert body["collection"] == []
    assert body["rewards"] == []


def test_first_scan_grants_collection_cards(client_and_factory):
    client, _factory = client_and_factory
    device_id = "dev-cards"
    assert _scan(client, device_id).status_code == 200

    codes = {c["code"] for c in _progress(client, device_id).json()["collection"]}
    assert "first_scan" in codes
    assert "first_eyebrow_quest" in codes  # the first quest was created


# --- level-up surfacing ----------------------------------------------------


def test_quest_complete_surfaces_level_fields(client_and_factory):
    client, _factory = client_and_factory
    device_id = "dev-level"
    _scan(client, device_id)
    quest_id = client.get(
        "/api/quest/current", headers={"X-Device-Id": device_id}
    ).json()["quest"]["id"]

    resp = client.post(
        f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": device_id}
    )
    assert resp.status_code == 200
    body = resp.json()
    assert "level" in body
    assert "level_name" in body
    assert isinstance(body["leveled_up"], bool)
    # +50 XP from the quest crosses the 100-XP/level... actually 50 < 100, so from level 1
    # the quest alone does not level up; the flag must reflect that honestly.
    assert body["total_xp"] == 50
