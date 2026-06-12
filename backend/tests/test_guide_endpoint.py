"""Integration tests for GET /api/guide?axis= — a SPECIFIC axis's canonical how-to guide.

This endpoint exists so the result '눈썹 따라하기 가이드 보기' link and the pickup '응, 왔어'
flow can show a guide BY AXIS, independent of the user's single open quest (M5). Before it,
those flows routed through /api/quest/current and showed whatever ONE quest was open — e.g. the
skin routine for an eyebrow guide (the reported bug).

Network-free; seeded reference data provides both axis guides (eyebrow_trim_v1, skin_routine_v1).
No device/scan is needed — the guide is the same first-party content for everyone.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from tests.conftest import file_backed_db
from app.db import get_session
from app.main import create_app
from app.seed import seed


@pytest.fixture
def client():
    with file_backed_db() as (override, factory):
        s = factory()
        try:
            seed(s)
        finally:
            s.close()
        app = create_app()
        app.dependency_overrides[get_session] = override
        try:
            yield TestClient(app)
        finally:
            app.dependency_overrides.clear()


def test_eyebrow_guide_returns_its_own_steps(client):
    resp = client.get("/api/guide", params={"axis": "eyebrow"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["axis"] == "eyebrow"
    assert body["title"]                       # canonical eyebrow guide title
    assert len(body["guide_steps"]) == 6       # eyebrow 6-step guide (PRD §7.2)
    # each step carries first-party text only (#7) — number + title + body, no embed url.
    for st in body["guide_steps"]:
        assert {"step_no", "title", "body"} <= set(st.keys())


def test_skin_guide_returns_skin_steps_not_eyebrow(client):
    """The bug was eyebrow→skin bleed. Asking for skin must return the SKIN routine."""
    resp = client.get("/api/guide", params={"axis": "skin"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["axis"] == "skin"
    assert body["guide_steps"]                 # skin routine has steps


def test_unknown_axis_is_rejected(client):
    resp = client.get("/api/guide", params={"axis": "nose_hair"})
    assert resp.status_code == 400
    assert resp.json()["error"] == "unknown_axis"


def test_guide_carries_no_score(client):
    """M5/§6.3: a guide is pure how-to — no absolute score key in the payload."""
    body = client.get("/api/guide", params={"axis": "eyebrow"}).json()
    assert "score" not in body
    assert "overall_score" not in body
    assert "band_label_key" not in body
