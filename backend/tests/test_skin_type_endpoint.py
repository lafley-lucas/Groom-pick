"""피부타입 설문 API — POST/GET /api/skin-type (핸드오프 copy_skintype PART B). ZERO network / ZERO LLM.

Covers:
  * POST: B3 판정(서버 권위)·users 행 영속·재응답(retake) 덮어쓰기·닫힌 집합 검증(422)·device 필수(400);
  * 응답 steps: 셀피 없이 루틴 4단계(cleansing→toner→moisture→suncream, spot 제외)에
    타입 가중 제품이 실린다 — 무사진 완결 경로(CP-SKIN-4);
  * B5 가중 정렬(CP-SKIN-5): oily → 약산성 클렌저가 T1을 제침, 민감 flag → 저자극 선크림 ↑,
    설문 없으면(또는 normal+none) 기존 T1 순서 그대로 — SKU 증설 0;
  * GET: 설문 전 null(유저 행 생성 안 함, 읽기 전용), 설문 후 저장값 + steps 재조회;
  * 스캔 경로 공유 자원: _resolve_skin_products 가 (skin_type, sensitive_flag)로 같은 가중을 탄다(B1).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app import main as M
from app.db import Base, get_session
from app.main import create_app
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


def _seed(TestingSession, *, category, name, tier, score100=80):
    s = TestingSession()
    try:
        p = Product(
            name=name,
            axis="skin",
            category=category,
            tier=tier,
            price_krw=10000,
            edu_note="왜 골랐는지 한 줄(노출 슬롯 필수).",
            is_starter=(tier == "T1"),
            score100=score100,
        )
        s.add(p)
        s.commit()
        return p.id
    finally:
        s.close()


def _seed_cleansers(TestingSession):
    _seed(TestingSession, category="gentle_cleanser", name="라운드랩 1025 독도 클렌저", tier="T1")
    _seed(TestingSession, category="gentle_cleanser", name="코스알엑스 약산성 굿모닝 젤", tier="T2")


def _seed_sunscreens(TestingSession):
    _seed(TestingSession, category="sunscreen", name="닥터지 그린 마일드 업 선 플러스", tier="T1")
    _seed(TestingSession, category="sunscreen", name="일리윤 저자극 이지워시 선크림", tier="T3")


def _post(c, q1, q2, q3, device="dev-st"):
    return c.post(
        "/api/skin-type", headers={"X-Device-Id": device}, json={"q1": q1, "q2": q2, "q3": q3}
    )


# --- POST /api/skin-type ----------------------------------------------------


def test_post_requires_device_header(client):
    c, _ = client
    r = c.post("/api/skin-type", json={"q1": "A", "q2": "A", "q3": "C"})
    assert r.status_code == 400


@pytest.mark.parametrize("body", [
    {"q1": "E", "q2": "A", "q3": "C"},
    {"q1": "A", "q2": "D", "q3": "C"},
    {"q1": "A", "q2": "A", "q3": "Z"},
    {"q1": "A", "q2": "A"},
    {"q1": "당기고 푸석해", "q2": "A", "q3": "C"},
])
def test_post_rejects_codes_outside_closed_set(client, body):
    """보기 코드는 닫힌 집합만(자유 텍스트/누락 → 422). 임의 JSON 저장 금지."""
    c, _ = client
    r = c.post("/api/skin-type", headers={"X-Device-Id": "dev-st"}, json=body)
    assert r.status_code == 422


def test_post_judges_and_persists(client):
    """서버가 권위(클라 재계산 없음): 판정값을 응답하고 users 행에 저장한다."""
    c, TestingSession = client
    r = _post(c, "B", "B", "B")
    assert r.status_code == 200
    data = r.json()
    assert data["skin_type"] == "combination"
    assert data["sensitive_flag"] == "mild"

    s = TestingSession()
    try:
        user = s.scalar(select(User).where(User.device_id == "dev-st"))
        assert user is not None
        assert user.skin_type_self_report == "combination"
        assert user.sensitive_flag == "mild"
    finally:
        s.close()


def test_post_retake_overwrites(client):
    """다시 해보기: 같은 기기의 재설문은 저장값을 덮어쓴다(행 1개 유지)."""
    c, TestingSession = client
    _post(c, "A", "A", "A")
    r = _post(c, "C", "C", "C")
    assert r.json()["skin_type"] == "oily"

    s = TestingSession()
    try:
        users = list(s.scalars(select(User).where(User.device_id == "dev-st")))
        assert len(users) == 1
        assert users[0].skin_type_self_report == "oily"
        assert users[0].sensitive_flag == "none"
    finally:
        s.close()


def test_post_returns_routine_steps_without_selfie(client):
    """CP-SKIN-4: 셀피 없이 루틴 4단계(스팟 제외) + 제품까지 완결. 시간대 칩 포함."""
    c, TestingSession = client
    _seed_cleansers(TestingSession)
    data = _post(c, "D", "C", "C").json()
    cats = [s["category"] for s in data["steps"]]
    assert cats == ["cleansing", "toner", "moisture", "suncream"]  # spot_bha 없음(트러블 미문항)
    by_cat = {s["category"]: s for s in data["steps"]}
    assert by_cat["suncream"]["time_of_day"] == "am"
    assert by_cat["cleansing"]["product_primary"]["name"].startswith("라운드랩")
    # 빈 카테고리는 제품 None — 화면이 '준비중'으로 처리(graceful).
    assert by_cat["toner"]["product_primary"] is None


# --- B5 가중 정렬 (CP-SKIN-5) ------------------------------------------------


def test_oily_reranks_low_ph_cleanser_over_t1(client):
    """oily → 약산성 클렌저가 T1 디폴트를 제치고 primary로 (정렬 weight만, SKU 증설 0)."""
    c, TestingSession = client
    _seed_cleansers(TestingSession)
    data = _post(c, "C", "C", "C").json()
    cleansing = [s for s in data["steps"] if s["category"] == "cleansing"][0]
    assert cleansing["product_primary"]["name"] == "코스알엑스 약산성 굿모닝 젤"
    assert cleansing["product_alt"]["name"] == "라운드랩 1025 독도 클렌저"


def test_normal_keeps_t1_curation(client):
    """normal + 민감 없음 → 가중 0, 기존 T1 큐레이션 그대로."""
    c, TestingSession = client
    _seed_cleansers(TestingSession)
    data = _post(c, "D", "C", "C").json()
    cleansing = [s for s in data["steps"] if s["category"] == "cleansing"][0]
    assert cleansing["product_primary"]["name"] == "라운드랩 1025 독도 클렌저"


def test_sensitive_flag_lifts_gentle_sunscreen(client):
    """민감 flag → 저자극 선크림이 T1을 제침 (B5: 무향·저자극·무기자차 선크림 ↑)."""
    c, TestingSession = client
    _seed_sunscreens(TestingSession)
    data = _post(c, "D", "C", "A").json()  # normal + strong
    sun = [s for s in data["steps"] if s["category"] == "suncream"][0]
    assert sun["product_primary"]["name"] == "일리윤 저자극 이지워시 선크림"


def test_scan_resolver_shares_the_same_weighting(client):
    """B1: 셀피 경로도 같은 가중을 탄다 — _resolve_skin_products(skin_type=...)."""
    _, TestingSession = client
    _seed_sunscreens(TestingSession)
    s = TestingSession()
    try:
        primary, alt, _ = M._resolve_skin_products(
            s, "suncream", skin_type="normal", sensitive_flag="strong"
        )
        assert primary["name"] == "일리윤 저자극 이지워시 선크림"
        # 인자 없으면(설문 전) 기존 정렬 그대로 — 무가중 경로 회귀 방지.
        primary0, _, _ = M._resolve_skin_products(s, "suncream")
        assert primary0["name"] == "닥터지 그린 마일드 업 선 플러스"
    finally:
        s.close()


# --- GET /api/skin-type -----------------------------------------------------


def test_get_before_survey_returns_nulls_and_creates_no_user(client):
    """설문 전 GET: null + 빈 steps. 읽기 전용 — 유저 행을 만들지 않는다."""
    c, TestingSession = client
    r = c.get("/api/skin-type", headers={"X-Device-Id": "dev-new"})
    assert r.status_code == 200
    assert r.json() == {"skin_type": None, "sensitive_flag": None, "steps": []}

    s = TestingSession()
    try:
        assert s.scalar(select(User).where(User.device_id == "dev-new")) is None
    finally:
        s.close()


def test_get_after_survey_returns_stored_result_with_steps(client):
    """설문 후 GET: 저장된 타입/flag + 가중 steps 재조회 (결과 재진입·MBTI 모먼트)."""
    c, TestingSession = client
    _seed_cleansers(TestingSession)
    _post(c, "C", "C", "B")
    data = c.get("/api/skin-type", headers={"X-Device-Id": "dev-st"}).json()
    assert data["skin_type"] == "oily"
    assert data["sensitive_flag"] == "mild"
    cleansing = [s for s in data["steps"] if s["category"] == "cleansing"][0]
    assert cleansing["product_primary"]["name"] == "코스알엑스 약산성 굿모닝 젤"
