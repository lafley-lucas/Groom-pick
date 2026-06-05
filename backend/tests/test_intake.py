"""Onboarding intake tests (STAGE 2 step ③, §9-A). ZERO network / ZERO LLM.

Covers:
  * infer_axis() is a pure deterministic 4-case rule (no questionnaire answer ever
    reaches a model — B2);
  * POST /api/intake persists the answers + inferred axis and returns IntakeResponse;
  * the "unsure"/"sideburn_shave" safety net resolves to eyebrow (a validated axis only,
    never an un-validated result axis — gate ①);
  * the q-enum whitelist rejects free text (no injected prompt can be stored);
  * POST /api/intake/{id}/convert flips converted_to_selfie and is scoped to the device.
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
from app.models.user import Intake
from app.services.intake import infer_axis, used_safety_net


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


# --- infer_axis pure function (4 cases) ---------------------------------


@pytest.mark.parametrize(
    "concern,expected",
    [
        ("skin", "skin"),
        ("eyebrow", "eyebrow"),
        ("sideburn_shave", "eyebrow"),  # un-validated axis -> safety net
        ("unsure", "eyebrow"),  # "don't know" -> safety net
    ],
)
def test_infer_axis_deterministic_four_cases(concern, expected):
    assert infer_axis(concern) == expected
    # always a validated axis, never sideburn/shave/nose_hair
    assert infer_axis(concern) in ("skin", "eyebrow")


def test_infer_axis_unknown_falls_back_to_eyebrow():
    assert infer_axis(None) == "eyebrow"
    assert infer_axis("garbage") == "eyebrow"


def test_used_safety_net_flag():
    assert used_safety_net("skin") is False
    assert used_safety_net("eyebrow") is False
    assert used_safety_net("sideburn_shave") is True
    assert used_safety_net("unsure") is True


# --- POST /api/intake ----------------------------------------------------


def test_intake_persists_and_returns_inferred_axis(client):
    c, _ = client
    resp = c.post(
        "/api/intake",
        headers={"X-Device-Id": "dev-intake-1"},
        json={"q1_concern": "skin", "q2_routine": "basic", "q3_time": "5min"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["inferred_axis"] == "skin"
    assert body["converted_to_selfie"] is False
    assert body["bridge_copy_key"] == "skin"
    assert body["id"]


def test_intake_unsure_routes_to_eyebrow_safety_net(client):
    c, Session = client
    resp = c.post(
        "/api/intake",
        headers={"X-Device-Id": "dev-intake-2"},
        json={"q1_concern": "unsure", "q2_routine": "none", "q3_time": "1_2min"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["inferred_axis"] == "eyebrow"
    assert body["bridge_copy_key"] == "eyebrow_safety_net"

    # answers are actually persisted (Q2/Q3 kept for later quest tailoring)
    s = Session()
    row = s.scalar(select(Intake).where(Intake.id == body["id"]))
    assert row.q1_concern == "unsure"
    assert row.q2_routine == "none"
    assert row.q3_time == "1_2min"
    assert row.inferred_axis == "eyebrow"


def test_intake_sideburn_shave_never_returns_unvalidated_axis(client):
    c, _ = client
    resp = c.post(
        "/api/intake",
        headers={"X-Device-Id": "dev-intake-3"},
        json={"q1_concern": "sideburn_shave", "q2_routine": "some", "q3_time": "10min_plus"},
    )
    assert resp.status_code == 200
    # gate ①: result axis is the eyebrow safety net, NOT sideburn/shave.
    assert resp.json()["inferred_axis"] == "eyebrow"


@pytest.mark.parametrize(
    "bad_body",
    [
        {"q1_concern": "잘생김", "q2_routine": "basic", "q3_time": "5min"},  # free text Q1
        {"q1_concern": "skin", "q2_routine": "lots", "q3_time": "5min"},  # bad Q2
        {"q1_concern": "skin", "q2_routine": "basic", "q3_time": "instant"},  # bad Q3
        {"q1_concern": "skin", "q2_routine": "basic"},  # missing Q3
        {"q1_concern": "<script>", "q2_routine": "basic", "q3_time": "5min"},  # injection
    ],
)
def test_intake_rejects_non_whitelisted_answers(client, bad_body):
    c, _ = client
    resp = c.post("/api/intake", headers={"X-Device-Id": "dev-bad"}, json=bad_body)
    assert resp.status_code == 422


def test_intake_requires_device_id(client):
    c, _ = client
    resp = c.post(
        "/api/intake",
        json={"q1_concern": "skin", "q2_routine": "basic", "q3_time": "5min"},
    )
    assert resp.status_code == 400
    assert resp.json() == {"error": "missing_device_id"}


# --- POST /api/intake/{id}/convert --------------------------------------


def test_convert_marks_converted_to_selfie(client):
    c, Session = client
    created = c.post(
        "/api/intake",
        headers={"X-Device-Id": "dev-conv"},
        json={"q1_concern": "eyebrow", "q2_routine": "basic", "q3_time": "5min"},
    ).json()

    resp = c.post(
        f"/api/intake/{created['id']}/convert",
        headers={"X-Device-Id": "dev-conv"},
    )
    assert resp.status_code == 200
    assert resp.json()["converted_to_selfie"] is True

    s = Session()
    row = s.scalar(select(Intake).where(Intake.id == created["id"]))
    assert row.converted_to_selfie is True

    # idempotent
    resp2 = c.post(
        f"/api/intake/{created['id']}/convert", headers={"X-Device-Id": "dev-conv"}
    )
    assert resp2.status_code == 200


def test_convert_is_scoped_to_owning_device(client):
    """A different device id cannot flip someone else's intake (404, not 200)."""
    c, _ = client
    created = c.post(
        "/api/intake",
        headers={"X-Device-Id": "owner"},
        json={"q1_concern": "skin", "q2_routine": "basic", "q3_time": "5min"},
    ).json()

    resp = c.post(
        f"/api/intake/{created['id']}/convert", headers={"X-Device-Id": "attacker"}
    )
    assert resp.status_code == 404


def test_convert_unknown_intake_404(client):
    c, _ = client
    resp = c.post("/api/intake/nope/convert", headers={"X-Device-Id": "dev"})
    assert resp.status_code == 404


# --- POST /api/intake (axis-first funnel, 핸드오프 §3) --------------------


def test_intake_axis_first_persists_axis_and_entry_choice(client):
    c, Session = client
    resp = c.post(
        "/api/intake",
        headers={"X-Device-Id": "dev-axis-1"},
        json={"axis": "skin", "entry_choice": "method"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["inferred_axis"] == "skin"
    assert body["entry_choice"] == "method"
    assert body["bridge_copy_key"] == "skin"
    assert body["converted_to_selfie"] is False

    s = Session()
    row = s.scalar(select(Intake).where(Intake.id == body["id"]))
    assert row.inferred_axis == "skin"
    assert row.entry_choice == "method"
    assert row.q1_concern is None  # legacy q-fields stay NULL on the axis-first path


def test_intake_axis_first_selfie_choice(client):
    c, _ = client
    resp = c.post(
        "/api/intake",
        headers={"X-Device-Id": "dev-axis-2"},
        json={"axis": "eyebrow", "entry_choice": "selfie"},
    )
    assert resp.status_code == 200
    assert resp.json()["entry_choice"] == "selfie"
    assert resp.json()["inferred_axis"] == "eyebrow"


def test_intake_axis_without_entry_choice_is_422(client):
    c, _ = client
    resp = c.post(
        "/api/intake", headers={"X-Device-Id": "dev-axis-3"}, json={"axis": "skin"}
    )
    assert resp.status_code == 422


@pytest.mark.parametrize(
    "bad",
    [
        {"axis": "shave", "entry_choice": "selfie"},  # gate ①: locked axis rejected
        {"axis": "sideburn", "entry_choice": "selfie"},  # locked axis
        {"axis": "nose_hair", "entry_choice": "selfie"},  # locked axis
        {"axis": "skin", "entry_choice": "browse"},  # entry_choice off-whitelist
        {"axis": "<script>", "entry_choice": "method"},  # injection
        {},  # neither shape provided
    ],
)
def test_intake_axis_first_rejects_invalid(client, bad):
    c, _ = client
    resp = c.post("/api/intake", headers={"X-Device-Id": "dev-axis-bad"}, json=bad)
    assert resp.status_code == 422
