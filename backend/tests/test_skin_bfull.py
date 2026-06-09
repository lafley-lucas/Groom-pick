"""Phase 3 — 피부 B-full 매핑 STUB + 루틴 머지 API (핸드오프 §5). ZERO network / ZERO LLM.

Covers:
  * map_skin_steps() STUB: 5단계 순서, owned→'owned', 심각 트러블→spot 'medical', 2밴드;
  * POST/GET /api/skin-routine: 저장·조회, SKIN_CATEGORIES 화이트리스트 검증, dedupe·정규순서;
  * 신규 기기 GET은 빈 배열(읽기 전용, 유저 생성 안 함).

map_skin_steps 본체는 mj 작업 영역 — 이 테스트는 *계약*(시그니처/타입/state/band)을 고정한다.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base, get_session
from app.main import create_app
from app.services.skin_step_mapping import SKIN_CATEGORIES, SkinPlan, map_skin_steps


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


# --- map_skin_steps STUB (계약 고정) -------------------------------------


def test_mild_has_all_five_steps_in_canonical_order():
    plan = map_skin_steps(50, "mild")
    assert isinstance(plan, SkinPlan)
    assert [s.category for s in plan.steps] == list(SKIN_CATEGORIES)
    assert [s.order for s in plan.steps] == [1, 2, 3, 4, 5]
    assert plan.band in ("관리 필요", "관리 됨")
    assert all(s.state in ("recommend", "owned", "medical") for s in plan.steps)


def test_trouble_none_skips_spot_bha_and_renumbers():
    plan = map_skin_steps(50, "none")
    cats = [s.category for s in plan.steps]
    assert "spot_bha" not in cats  # none -> spot 단계 제외
    assert cats == ["cleansing", "toner", "moisture", "suncream"]
    assert [s.order for s in plan.steps] == [1, 2, 3, 4]
    assert plan.medical_routing is False


def test_trouble_mild_recommends_spot_bha():
    plan = map_skin_steps(50, "mild")
    state = {s.category: s.state for s in plan.steps}
    assert state["spot_bha"] == "recommend"
    assert plan.medical_routing is False


def test_trouble_severe_routes_spot_to_medical():
    plan = map_skin_steps(40, "severe")
    state = {s.category: s.state for s in plan.steps}
    assert state["spot_bha"] == "medical"
    assert plan.medical_routing is True


def test_owned_categories_render_as_owned_state():
    plan = map_skin_steps(50, "mild", owned_categories=["cleansing", "moisture"])
    state = {s.category: s.state for s in plan.steps}
    assert state["cleansing"] == "owned"
    assert state["moisture"] == "owned"
    assert state["toner"] == "recommend"


def test_band_threshold_two_bands():
    assert map_skin_steps(80, "none").band == "관리 됨"
    assert map_skin_steps(40, "none").band == "관리 필요"


def test_step_order_is_cleansing_toner_moisture_suncream_spot():
    plan = map_skin_steps(50, "mild")
    assert [s.category for s in plan.steps] == ["cleansing", "toner", "moisture", "suncream", "spot_bha"]


def test_time_of_day_chips():
    plan = map_skin_steps(50, "mild")
    tod = {s.category: s.time_of_day for s in plan.steps}
    assert tod["cleansing"] == "both"
    assert tod["toner"] == "both"
    assert tod["moisture"] == "both"
    assert tod["suncream"] == "am"
    assert tod["spot_bha"] == "pm"


def test_soothing_is_not_in_routine():
    assert "soothing" not in [s.category for s in map_skin_steps(50, "mild").steps]


# --- /api/skin-routine (루틴 머지 저장/조회) -----------------------------


def test_skin_routine_save_and_get(client):
    c, _ = client
    r = c.post(
        "/api/skin-routine",
        headers={"X-Device-Id": "dev-sr"},
        json={"owned": ["moisture", "cleansing"]},
    )
    assert r.status_code == 200
    # dedupe + canonical(SKIN_CATEGORIES) order
    assert r.json()["owned"] == ["cleansing", "moisture"]

    g = c.get("/api/skin-routine", headers={"X-Device-Id": "dev-sr"})
    assert g.status_code == 200
    assert g.json()["owned"] == ["cleansing", "moisture"]


def test_skin_routine_rejects_unknown_category(client):
    c, _ = client
    r = c.post(
        "/api/skin-routine",
        headers={"X-Device-Id": "dev-sr2"},
        json={"owned": ["cleansing", "잘생김"]},  # free text -> 422
    )
    assert r.status_code == 422


def test_skin_routine_dedupes_and_canonical_order(client):
    c, _ = client
    r = c.post(
        "/api/skin-routine",
        headers={"X-Device-Id": "dev-sr3"},
        json={"owned": ["moisture", "cleansing", "cleansing", "suncream"]},
    )
    assert r.json()["owned"] == ["cleansing", "moisture", "suncream"]


def test_skin_routine_get_empty_for_new_device(client):
    c, _ = client
    g = c.get("/api/skin-routine", headers={"X-Device-Id": "dev-fresh"})
    assert g.status_code == 200
    assert g.json()["owned"] == []


def test_skin_routine_requires_device_id(client):
    c, _ = client
    r = c.post("/api/skin-routine", json={"owned": ["cleansing"]})
    assert r.status_code == 400
