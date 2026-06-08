"""Integration tests for the quest endpoints (⑤): /api/quest/current + complete.

Network-free (VISION_CLIENT=mock). The scan goes through the REAL mock engine so the
first-quest generation runs end-to-end; the quest endpoints are then exercised directly.

Asserts:
  * a first scan creates one open quest, returned by /api/quest/current with inline guide
    steps + recommended products,
  * §7.3: NO exact price is leaked (only price_band); products carry edu_note + source_url,
  * M5: only ONE quest; the other validated axes appear as locked cards,
  * complete awards +50 XP, is idempotent, is device-scoped (another device gets 404),
  * a concurrent optimistic-lock collision surfaces as a retryable 409, not a 500.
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
from app.services.progress import ProgressConflict, ProgressService

_FAKE_IMAGE_B64 = base64.b64encode(b"not-a-real-image").decode("ascii")


@pytest.fixture
def client_and_factory():
    with file_backed_db() as (override, factory):
        # Reference data is required for quest generation (eyebrow axis/guide/products).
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


def _current(client: TestClient, device_id: str):
    return client.get("/api/quest/current", headers={"X-Device-Id": device_id})


def test_first_scan_creates_quest_returned_by_current(client_and_factory):
    client, _factory = client_and_factory
    device_id = "dev-q1"

    scan_resp = _scan(client, device_id)
    assert scan_resp.status_code == 200
    assert scan_resp.json().get("quest_id")  # first scan emitted a quest id

    resp = _current(client, device_id)
    assert resp.status_code == 200
    body = resp.json()
    quest = body["quest"]
    assert quest is not None
    assert quest["axis"] == "eyebrow"          # §6.2
    assert quest["type"] == "instant"
    assert len(quest["guide_steps"]) == 6      # eyebrow 6-step guide (PRD §7.2)
    assert quest["products"]                    # at least one recommended tool

    # M5: only one quest; skin shows as a locked "다음에 도전" card.
    locked_codes = {a["axis"] for a in body["locked_axes"]}
    assert "skin" in locked_codes
    assert "eyebrow" not in locked_codes


def test_quest_products_expose_price_band_not_exact_price(client_and_factory):
    client, _factory = client_and_factory
    device_id = "dev-q-price"
    _scan(client, device_id)

    resp = _current(client, device_id)
    products = resp.json()["quest"]["products"]
    assert products
    for p in products:
        # §7.3: a coarse band, NOT an exact price. The card must carry no numeric price key.
        assert p["price_band"] in ("budget", "mid", "premium")
        assert "price" not in p          # no exact-price field
        assert "edu_note" in p           # 30s educational note
        assert "source_url" in p         # link-out slot
    # A5 belt-and-suspenders: the response must not echo the uploaded image.
    assert _FAKE_IMAGE_B64 not in resp.text


def test_no_score_on_quest_screen(client_and_factory):
    """M5/§6.3: the quest payload carries no absolute score / score headline."""
    client, _factory = client_and_factory
    device_id = "dev-q-score"
    _scan(client, device_id)
    quest = _current(client, device_id).json()["quest"]
    assert "score" not in quest
    assert "overall_score" not in quest


def test_completed_axis_is_marked_completed_not_locked(client_and_factory):
    """BUG6: a finished axis must read as 완료(✓), not a generic 🔒 lock. After completing the
    eyebrow quest, /api/quest/current's locked_axes carries completed=True for eyebrow."""
    client, _factory = client_and_factory
    device_id = "dev-q-completed-flag"
    _scan(client, device_id)
    quest_id = _current(client, device_id).json()["quest"]["id"]
    client.post(f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": device_id})

    locked = {a["axis"]: a for a in _current(client, device_id).json()["locked_axes"]}
    assert locked["eyebrow"]["completed"] is True   # finished -> 완료
    assert locked["skin"]["completed"] is False      # untouched -> still 🔒


def test_scan_payload_reports_completed_axes_and_rotates(client_and_factory):
    """BUG3/BUG5: once an axis is done, the scan payload lists it in completed_axes (so the
    result screen hides that axis's products) AND the next quest rotates to the other axis."""
    client, _factory = client_and_factory
    device_id = "dev-q-completed-axes"
    _scan(client, device_id)
    quest_id = _current(client, device_id).json()["quest"]["id"]
    client.post(f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": device_id})

    # A fresh scan after completing eyebrow.
    body = _scan(client, device_id).json()
    assert "eyebrow" in body["completed_axes"]        # BUG3: result screen will hide eyebrow products
    # BUG5: the new quest rotates off the finished eyebrow to skin.
    assert _current(client, device_id).json()["quest"]["axis"] == "skin"


def test_complete_awards_xp_and_is_idempotent(client_and_factory):
    client, factory = client_and_factory
    device_id = "dev-q-complete"
    _scan(client, device_id)
    quest_id = _current(client, device_id).json()["quest"]["id"]

    first = client.post(f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": device_id})
    assert first.status_code == 200
    assert first.json()["status"] == "done"
    assert first.json()["total_xp"] == 50  # +50 XP for the quest

    # Idempotent: a second complete awards nothing more.
    second = client.post(f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": device_id})
    assert second.status_code == 200
    assert second.json()["total_xp"] == 50

    # The user's XP is exactly 50 (no double award).
    s = factory()
    try:
        user = s.query(User).filter(User.device_id == device_id).one()
        assert user.total_xp == 50
    finally:
        s.close()


def test_complete_is_device_scoped(client_and_factory):
    """Another device cannot complete (or even see) someone else's quest -> 404."""
    client, _factory = client_and_factory
    owner = "dev-owner"
    attacker = "dev-attacker"
    _scan(client, owner)
    quest_id = _current(client, owner).json()["quest"]["id"]

    resp = client.post(
        f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": attacker}
    )
    assert resp.status_code == 404
    assert resp.json()["error"] == "quest_not_found"


def test_current_is_null_when_no_quest(client_and_factory):
    """A device with no scan/quest gets quest=null (not an error), with locked axes."""
    client, _factory = client_and_factory
    resp = _current(client, "dev-never-scanned")
    assert resp.status_code == 200
    assert resp.json()["quest"] is None


def test_complete_progress_conflict_maps_to_409(client_and_factory, monkeypatch):
    """C3: an optimistic-lock collision inside complete_quest must surface as a retryable
    409 (not a 500). Verifies the handler's ProgressConflict -> 409 conversion contract.

    We force the conflict by monkeypatching ProgressService.complete_quest to raise
    ProgressConflict — the same exception the real optimistic-lock path raises when two
    sessions hold the same User stale (see test_models.py::test_optimistic_lock_*). This
    keeps the test deterministic at the endpoint level while exercising the exact contract.
    """
    client, _factory = client_and_factory
    device_id = "dev-q-conflict"
    _scan(client, device_id)
    quest_id = _current(client, device_id).json()["quest"]["id"]

    def _raise_conflict(self, *args, **kwargs):
        raise ProgressConflict("simulated stale-write collision")

    monkeypatch.setattr(ProgressService, "complete_quest", _raise_conflict)

    resp = client.post(
        f"/api/quest/{quest_id}/complete", headers={"X-Device-Id": device_id}
    )
    assert resp.status_code == 409
    assert resp.json()["error"] == "progress_conflict"
