import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base, get_session
from app.main import create_app
from app.services.baumann_engine import load_instrument, score
from app.services.baumann_full_payload import build_full_report


# ---------------------------------------------------------------------------
# Local client fixture — same pattern as test_baumann_endpoint.py
# ---------------------------------------------------------------------------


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


def _osp_w_answers(inst):
    # OD/SR/PN/WT 모두 first_pole(첫 보기) → OSPW
    return [{"question_id": q["id"], "option_id": q["options"][0]["id"]} for q in inst["questions"]]


def test_full_report_exposes_nickname_and_code():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _osp_w_answers(inst))
    out = build_full_report(inst, r, products_by_slot={}, slot_order=[])
    assert out["type_code"] == "OSPW"
    assert out["nickname"] == inst["types"]["OSPW"]["nickname"]
    assert out["instrument_id"] == "baumann_male_64"


def test_full_report_exposes_result_copy():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _osp_w_answers(inst))
    out = build_full_report(inst, r, products_by_slot={}, slot_order=[])
    rc = out["result_copy"]
    assert rc["headline"] == inst["types"]["OSPW"]["result_copy"]["headline"]
    assert len(rc["tips"]) == 3
    # tips[2]는 16타입 전부 '매일 선크림' 수렴(습관 형성 장치)
    assert "선크림" in rc["tips"][2]


def test_all_types_have_result_copy_with_three_tips():
    inst = load_instrument("baumann_male_64")
    assert len(inst["types"]) == 16
    for code, t in inst["types"].items():
        rc = t.get("result_copy")
        assert rc, f"{code} missing result_copy"
        assert rc["headline"], f"{code} empty headline"
        assert len(rc["tips"]) == 3, f"{code} tips != 3"
        # 점수 헤드라인 금지(M5): 숫자만으로 된 헤드라인 아님
        assert not rc["headline"].strip().isdigit()
        # 진단 금지(카피 동결)
        assert "진단" not in rc["headline"]


def test_full_report_axes_have_labels_and_strength():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _osp_w_answers(inst))
    out = build_full_report(inst, r, products_by_slot={}, slot_order=[])
    od = out["axes"]["OD"]
    assert od["pole"] == "O"
    assert od["first_label"] == "지성" and od["second_label"] == "건성"
    assert od["strength_label"] == "매우 강함"  # strong_first
    assert od["axis_name"] == inst["axes"]["OD"]["name"]


def test_full_report_effect_tags_and_disclaimer():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _osp_w_answers(inst))
    out = build_full_report(inst, r, products_by_slot={}, slot_order=[])
    # O+S+P+W 태그가 합쳐진다(중복 제거) — 각 축의 태그 4개 모두 테스트
    tag_map = inst["routing"]["user_facing_tags"]
    for pole in ("O", "S", "P", "W"):
        pole_tags = tag_map.get(pole, [])
        if pole_tags:  # only poles that actually define tags
            assert any(t in out["effect_tags"] for t in pole_tags), f"{pole} tags missing: {out['effect_tags']}"
    assert "의학적 진단을 대체" in out["disclaimer"]
    assert out["confidence"] == "high"
    # safety gate 개념 없음(64는 트러블 문항 없음) → 키 미존재 또는 none
    assert out.get("safety_gate", "none") == "none"


# ---------------------------------------------------------------------------
# Endpoint tests — POST /api/skin-report-full
# ---------------------------------------------------------------------------


def _answers_payload(c, instrument_id, picker):
    inst = c.get(f"/api/instrument/{instrument_id}").json()
    return [{"question_id": q["id"], "option_id": picker(q)} for q in inst["questions"]]


def test_post_skin_report_full_returns_precision_payload(client):
    c, _ = client
    answers = _answers_payload(c, "baumann_male_64", lambda q: q["options"][0]["id"])
    r = c.post(
        "/api/skin-report-full",
        headers={"X-Device-Id": "dev-full-01"},
        json={"instrument_id": "baumann_male_64", "answers": answers},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["type_code"] == "OSPW"
    assert body["nickname"]
    assert body["axes"]["OD"]["strength_label"]
    assert isinstance(body["products"], list)


def test_post_skin_report_full_rejects_bad_option(client):
    c, _ = client
    r = c.post(
        "/api/skin-report-full",
        headers={"X-Device-Id": "dev-full-02"},
        json={"instrument_id": "baumann_male_64", "answers": [{"question_id": "OD_01", "option_id": "z"}]},
    )
    assert r.status_code == 422
