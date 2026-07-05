"""바우만 빠른 진단 API — POST/GET /api/skin-report. ZERO network / ZERO LLM.

POST: 14문항 중 q1~q12(닫힌 집합) 판정·users 영속·닫힌 집합 검증(422)·device 필수(400).
파생 2값(skin_type_self_report/sensitive_flag)도 함께 저장 → 기존 스캔/칩 호환.
severe → 루틴 빈 리스트 + safety_gate=severe. 루틴은 slot 라우팅(pole -> slot_id) + slot 내
score100 랭킹(catalog v3 sync §4/§5) — concern_vector 기반 재정렬은 폐지됐다(Task 6).
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base, get_session
from app.main import create_app
from app.models.analytics import AnalyticsEvent
from app.models.catalog import Product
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


def _seed_slot(TestingSession, *, slot_id, name, tier="T1", score100=80):
    s = TestingSession()
    try:
        s.add(Product(
            name=name, axis="skin", category=slot_id, slot_id=slot_id, tier=tier,
            price_krw=10000, source_url="https://x", brand="B", ingredients="i",
            edu_note="왜 골랐는지 한 줄.", is_starter=(tier == "T1"), score100=score100,
        ))
        s.commit()
    finally:
        s.close()


def _answers(**over):
    base = {
        "q1": "neutral", "q2": "no", "q3": "none", "q4": "none", "q5": "none",
        "q6": "none", "q7": "short", "q8": "indoor", "q9": "u20",
        "q10": "none", "q11": "wet", "q12": "any",
    }
    base.update(over)
    return base


def _post(c, answers, device="dev-bm"):
    return c.post("/api/skin-report", headers={"X-Device-Id": device}, json=answers)


def test_post_requires_device_header(client):
    c, _ = client
    r = c.post("/api/skin-report", json=_answers())  # X-Device-Id 헤더 없음
    assert r.status_code == 400


def test_post_rejects_codes_outside_closed_set(client):
    c, _ = client
    bad = _answers()
    bad["q1"] = "당기고 푸석해"
    assert _post(c, bad).status_code == 422


def test_post_returns_report_and_persists_all_three(client):
    c, TestingSession = client
    data = _post(c, _answers(q1="whole_oily", q3="often", q4="often", q7="long", q8="yes", q9="50p")).json()
    assert data["baumann_type"] == "OSPW"
    assert data["safety_gate"] == "none"
    assert len(data["concern_bands"]) >= 4
    assert data["routine"]["base"] == ["CL-S", "TO-S", "MO-OS", "SU-S"]  # O+S 슬롯

    s = TestingSession()
    try:
        user = s.scalar(select(User).where(User.device_id == "dev-bm"))
        assert user.baumann_type == "OSPW"
        assert user.skin_type_self_report == "oily"     # 파생
        assert user.sensitive_flag == "strong"          # 파생(s>=6)
    finally:
        s.close()


def test_severe_gate_blocks_routine(client):
    c, _ = client
    data = _post(c, _answers(q10="severe")).json()
    assert data["safety_gate"] == "severe"
    assert data["routine"]["base"] == []
    assert data["routine"]["steps"] == []


def test_routine_steps_carry_products_and_time(client):
    c, _ = client
    # dry(D)+resistant(R) → base slot = CL-S/TO-S/MO-D/SU-D(§4 resolve_base_slots)
    _seed_slot(client[1], slot_id="CL-S", name="라운드랩 1025 독도 클렌저")
    _seed_slot(client[1], slot_id="SU-D", name="닥터지 그린 마일드 업 선")
    data = _post(c, _answers(q1="dry")).json()
    steps = data["routine"]["steps"]
    slots = [s["slot_id"] for s in steps]
    assert "CL-S" in slots and "SU-D" in slots
    sun = [s for s in steps if s["slot_id"] == "SU-D"][0]
    assert sun["time_of_day"] == "am"
    cleanse = [s for s in steps if s["slot_id"] == "CL-S"][0]
    assert cleanse["product_primary"]["name"].startswith("라운드랩")


def test_slot_ranking_orders_by_score100_desc(client):
    """동일 slot 내 여러 제품 → score100 내림차순으로 product_primary 결정(§5, concern 재정렬 폐지)."""
    c, _ = client
    _seed_slot(client[1], slot_id="CL-S", name="순한 크림 클렌저", tier="T1", score100=90)
    _seed_slot(client[1], slot_id="CL-S", name="코스알엑스 약산성 젤", tier="T2", score100=95)
    # whole_oily + often*2 → SR sum>=4(S) → sens=True → cleanser slot = CL-S
    data = _post(c, _answers(q1="whole_oily", q3="often", q4="often")).json()
    cleanse = [s for s in data["routine"]["steps"] if s["slot_id"] == "CL-S"][0]
    assert cleanse["product_primary"]["name"] == "코스알엑스 약산성 젤"


def test_get_before_survey_returns_null(client):
    c, _ = client
    r = c.get("/api/skin-report", headers={"X-Device-Id": "dev-fresh"})
    assert r.status_code == 200
    assert r.json()["baumann_type"] is None


def test_type_name_friendly_label(client):
    c, _ = client
    # neutral baseline → 중성형
    assert _post(c, _answers(q1="neutral")).json()["type_name"] == "균형 잡힌 중성형"
    # 복합(tzone) → 이름에 '복합' 포함
    assert "복합" in _post(c, _answers(q1="tzone_only"), device="dev2").json()["type_name"]


def test_baumann_report_event_logs_confidence(client):
    """baumann_report 이벤트 meta에 baumann_type·gate·confidence(닫힌 집합 코드만)."""
    c, TestingSession = client
    _post(c, _answers(q1="neutral"))  # neutral → confidence low
    s = TestingSession()
    try:
        ev = s.scalar(
            select(AnalyticsEvent).where(AnalyticsEvent.event_type == "baumann_report")
        )
        assert ev is not None
        assert ev.meta["confidence"] == "low"
        assert ev.meta["baumann_type"]
        assert ev.meta["gate"] == "none"
    finally:
        s.close()
