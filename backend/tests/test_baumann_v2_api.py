# -*- coding: utf-8 -*-
"""v2 리커트 API 계약 — /api/instrument 확장, /api/skin-report-full v2 분기,
product-action instrument_id(CP-8), report-feedback, PHOTO_ENABLED 게이트(CP-9 재료).
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.config import get_settings
from app.db import Base, get_session
from app.main import create_app
from app.models.analytics import AnalyticsEvent
from app.models.catalog import Product
from app.models.product_action import UserProductAction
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


def _v2_answers(c, instrument_id, *, likert=3, gate="none", varied=False):
    """서빙된 instrument로 답안 구성 — 리커트=value, 선지형=option_id(첫 보기)."""
    inst = c.get(f"/api/instrument/{instrument_id}").json()
    out = []
    for i, q in enumerate(inst["questions"]):
        if q.get("format") == "likert5":
            v = ((i % 5) + 1) if varied else likert
            out.append({"question_id": q["id"], "value": v})
        elif q["id"] in ("q10", "GATE_TROUBLE"):
            out.append({"question_id": q["id"], "option_id": gate})
        else:
            out.append({"question_id": q["id"], "option_id": q["options"][0]["id"]})
    return out


# --- GET /api/instrument (v2 확장 직렬화) ------------------------------------

def test_instrument_64v2_serves_three_elements_without_scores(client):
    c, _ = client
    inst = c.get("/api/instrument/baumann_male_64_v2").json()
    assert inst["id"] == "baumann_male_64_v2"
    assert inst["scale_labels"]["1"] and inst["scale_labels"]["5"]
    likerts = [q for q in inst["questions"] if q.get("format") == "likert5"]
    assert len(likerts) == 63
    q = likerts[0]
    assert q["context"] and q["statement"] and q["anchors"]["1"] and q["anchors"]["5"]
    # 채점 정보 미노출(서버 권위): 어떤 옵션에도 score 없음
    for qq in inst["questions"]:
        for o in qq["options"]:
            assert "score" not in o
    # CP-3: 게이트 문항 마지막 + 같은 축 연속 없음
    assert inst["questions"][-1]["id"] == "GATE_TROUBLE"
    axes = [q["axis"] for q in inst["questions"] if q.get("axis")]
    assert all(a != b for a, b in zip(axes, axes[1:]))


def test_instrument_quick12v2_mixed_formats(client):
    c, _ = client
    inst = c.get("/api/instrument/quick_male_12_v2").json()
    fmt = {q["id"]: q.get("format") for q in inst["questions"]}
    assert [fmt[f"q{i}"] for i in (3, 4, 5, 6, 7, 8)] == ["likert5"] * 6   # CP-2
    assert [fmt[f"q{i}"] for i in (1, 2, 9, 10, 11, 12)] == ["categorical"] * 6
    q1 = next(q for q in inst["questions"] if q["id"] == "q1")
    assert q1["options"][0]["label"]   # 선지형 라벨 서빙(프론트 하드코딩 제거)


# --- POST /api/skin-report-full (v2 분기) ------------------------------------

def test_precision_v2_submit_full_shape(client):
    c, TS = client
    answers = _v2_answers(c, "baumann_male_64_v2", varied=True)
    r = c.post("/api/skin-report-full", headers={"X-Device-Id": "dev-v2-01"},
               json={"instrument_id": "baumann_male_64_v2", "answers": answers,
                     "meta": {"duration_sec": 240}})
    assert r.status_code == 200
    body = r.json()
    assert body["instrument_id"] == "baumann_male_64_v2"
    assert len(body["type_code"]) == 4 and body["nickname"]
    assert body["estimate"] is False
    assert body["safety_gate"] == "none"
    assert body["confidence"] == "high"
    assert body["axes"]["OD"]["strength_label"]
    s = TS()
    try:
        u = s.scalar(select(User).where(User.device_id == "dev-v2-01"))
        assert u.baumann_type == body["type_code"]
        assert u.baumann_source == "precision_v2"
    finally:
        s.close()


def test_precision_v2_straight_lining_lowers_confidence(client):
    c, _ = client
    answers = _v2_answers(c, "baumann_male_64_v2", likert=3)
    r = c.post("/api/skin-report-full", headers={"X-Device-Id": "dev-v2-02"},
               json={"instrument_id": "baumann_male_64_v2", "answers": answers})
    assert r.status_code == 200
    assert r.json()["confidence"] == "low"    # CP-10


def test_precision_v2_severe_gate_blocks_products(client):
    c, _ = client
    answers = _v2_answers(c, "baumann_male_64_v2", varied=True, gate="severe")
    r = c.post("/api/skin-report-full", headers={"X-Device-Id": "dev-v2-03"},
               json={"instrument_id": "baumann_male_64_v2", "answers": answers})
    assert r.status_code == 200
    body = r.json()
    assert body["safety_gate"] == "severe"
    assert body["products"] == []             # F-7/CP-7: 추천 차단


def test_quick_v2_submit_estimate_and_legacy_columns(client):
    c, TS = client
    answers = _v2_answers(c, "quick_male_12_v2", likert=5)
    r = c.post("/api/skin-report-full", headers={"X-Device-Id": "dev-v2-04"},
               json={"instrument_id": "quick_male_12_v2", "answers": answers,
                     "meta": {"duration_sec": 55}})
    assert r.status_code == 200
    body = r.json()
    assert body["estimate"] is True           # F-4: "간단 체크 기반 추정" 배지 재료
    assert body["nickname"] and body["axes"]["SR"]["strength_label"]
    s = TS()
    try:
        u = s.scalar(select(User).where(User.device_id == "dev-v2-04"))
        assert u.baumann_source == "quick_v2"
        assert u.skin_type_self_report        # v1 퀵과 동일한 파생 2값 유지
        assert u.sensitive_flag
    finally:
        s.close()


def test_quick_v2_severe_gate_blocks_products(client):
    c, _ = client
    answers = _v2_answers(c, "quick_male_12_v2", likert=5, gate="severe")
    r = c.post("/api/skin-report-full", headers={"X-Device-Id": "dev-v2-05"},
               json={"instrument_id": "quick_male_12_v2", "answers": answers})
    assert r.status_code == 200
    assert r.json()["safety_gate"] == "severe"
    assert r.json()["products"] == []


def test_v2_rejects_missing_answers(client):
    c, _ = client
    answers = _v2_answers(c, "baumann_male_64_v2")[:-1]
    r = c.post("/api/skin-report-full", headers={"X-Device-Id": "dev-v2-06"},
               json={"instrument_id": "baumann_male_64_v2", "answers": answers})
    assert r.status_code == 422


def test_v1_64_path_still_works(client):
    c, _ = client
    inst = c.get("/api/instrument/baumann_male_64").json()
    answers = [{"question_id": q["id"], "option_id": q["options"][0]["id"]}
               for q in inst["questions"]]
    r = c.post("/api/skin-report-full", headers={"X-Device-Id": "dev-v1-01"},
               json={"instrument_id": "baumann_male_64", "answers": answers})
    assert r.status_code == 200
    assert r.json()["type_code"] == "OSPW"


# --- CP-8: product-action instrument_id --------------------------------------

def _seed_product(TS) -> str:
    s = TS()
    try:
        p = Product(name="립케어 토너", category="toner", axis="skin", tier="T1")
        s.add(p)
        s.commit()
        return p.id
    finally:
        s.close()


def test_product_action_records_instrument_id(client):
    c, TS = client
    pid = _seed_product(TS)
    r = c.post("/api/product-action", headers={"X-Device-Id": "dev-pa-01"},
               json={"product_id": pid, "action": "link_clicked", "axis": "skin",
                     "instrument_id": "quick_male_12_v2"})
    assert r.status_code == 200
    s = TS()
    try:
        row = s.scalar(select(UserProductAction))
        assert row.instrument_id == "quick_male_12_v2"
    finally:
        s.close()


def test_product_action_unknown_instrument_nulled(client):
    c, TS = client
    pid = _seed_product(TS)
    r = c.post("/api/product-action", headers={"X-Device-Id": "dev-pa-02"},
               json={"product_id": pid, "action": "link_clicked", "axis": "skin",
                     "instrument_id": "totally_fake"})
    assert r.status_code == 200
    s = TS()
    try:
        row = s.scalar(select(UserProductAction))
        assert row.instrument_id is None
    finally:
        s.close()


# --- report-feedback ---------------------------------------------------------

def test_report_feedback_logged(client):
    c, TS = client
    r = c.post("/api/report-feedback", headers={"X-Device-Id": "dev-fb-01"},
               json={"instrument_id": "baumann_male_64_v2", "helpful": True})
    assert r.status_code == 200
    s = TS()
    try:
        ev = s.scalar(select(AnalyticsEvent).where(AnalyticsEvent.event_type == "report_feedback"))
        assert ev is not None
        assert ev.meta["instrument_id"] == "baumann_male_64_v2"
    finally:
        s.close()


# --- PHOTO_ENABLED 게이트(F-6) ------------------------------------------------

def test_scan_returns_503_when_photo_disabled(client, monkeypatch):
    c, _ = client
    monkeypatch.setenv("PHOTO_ENABLED", "false")
    get_settings.cache_clear()
    try:
        r = c.post("/api/scan", headers={"X-Device-Id": "dev-photo-01"},
                   json={"image": "aGk=", "media_type": "image/jpeg"})
        assert r.status_code == 503
        assert r.json()["error"] == "photo_disabled"
    finally:
        get_settings.cache_clear()   # 다음 테스트가 conftest 기본(true)으로 복귀하도록
