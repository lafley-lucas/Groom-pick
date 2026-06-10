"""Phase 4-2 — 구매->재방문 픽업 루프 (핸드오프 v2.1 §6, CP-9). ZERO network / ZERO LLM.

Covers:
  * POST /api/product-action: 적재, 멱등(중복 무시), 닫힌 집합 검증(400), 없는 제품(404), device 필수(400);
  * GET /api/home-pickup: 단계 진행(link_clicked->purchase / purchase_confirmed->delivery /
    delivery_confirmed->카드 없음), skipped 제외, 후보 여럿이면 최근 1개, 위조 scan_id 무해 처리.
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
from app.models.catalog import Product
from app.models.product_action import UserProductAction
from app.models.scan import Scan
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


def _seed_product(TestingSession, name="독도 클렌저", category="cleansing") -> str:
    s = TestingSession()
    try:
        p = Product(name=name, category=category, axis="skin", tier="T1")
        s.add(p)
        s.commit()
        return p.id
    finally:
        s.close()


def _act(c, pid, action, axis="skin", scan_id=None, device="dev-pa"):
    body = {"product_id": pid, "action": action, "axis": axis}
    if scan_id is not None:
        body["scan_id"] = scan_id
    return c.post("/api/product-action", headers={"X-Device-Id": device}, json=body)


def _pickup(c, device="dev-pa"):
    return c.get("/api/home-pickup", headers={"X-Device-Id": device})


# --- POST /api/product-action -------------------------------------------


def test_link_click_then_pickup_asks_purchase(client):
    c, S = client
    pid = _seed_product(S)
    r = _act(c, pid, "link_clicked")
    assert r.status_code == 200
    assert r.json()["recorded"] == "link_clicked"

    card = _pickup(c).json()["card"]
    assert card is not None
    assert card["stage"] == "purchase"
    assert card["product_id"] == pid
    assert card["confirm_action"] == "purchase_confirmed"
    assert card["axis"] == "skin"


def test_purchase_confirmed_advances_to_delivery(client):
    c, S = client
    pid = _seed_product(S)
    _act(c, pid, "link_clicked")
    _act(c, pid, "purchase_confirmed")

    card = _pickup(c).json()["card"]
    assert card["stage"] == "delivery"
    assert card["confirm_action"] == "delivery_confirmed"


def test_delivery_confirmed_clears_the_card(client):
    c, S = client
    pid = _seed_product(S)
    _act(c, pid, "link_clicked")
    _act(c, pid, "purchase_confirmed")
    _act(c, pid, "delivery_confirmed")

    assert _pickup(c).json()["card"] is None


def test_skipped_excludes_the_card(client):
    c, S = client
    pid = _seed_product(S)
    _act(c, pid, "link_clicked")
    _act(c, pid, "skipped")

    assert _pickup(c).json()["card"] is None


def test_action_is_idempotent(client):
    c, S = client
    pid = _seed_product(S)
    _act(c, pid, "link_clicked")
    _act(c, pid, "link_clicked")  # 중복 — 두 번째는 무시(UNIQUE)

    # 여전히 유효한 카드 1개(중복 적재로 깨지지 않음).
    card = _pickup(c).json()["card"]
    assert card is not None and card["stage"] == "purchase"


def test_most_recent_pending_product_wins(client):
    c, S = client
    p1 = _seed_product(S, name="클렌저", category="cleansing")
    p2 = _seed_product(S, name="선크림", category="suncream")
    _act(c, p1, "link_clicked")
    _act(c, p2, "link_clicked")  # 더 최근

    card = _pickup(c).json()["card"]
    assert card["product_id"] == p2


def test_unknown_action_rejected(client):
    c, S = client
    pid = _seed_product(S)
    r = _act(c, pid, "definitely_bought_it")
    assert r.status_code == 400


def test_unknown_axis_rejected(client):
    c, S = client
    pid = _seed_product(S)
    r = _act(c, pid, "link_clicked", axis="hair")
    assert r.status_code == 400


def test_missing_product_404(client):
    c, _ = client
    r = _act(c, "no-such-product", "link_clicked")
    assert r.status_code == 404


def test_forged_scan_id_is_harmless(client):
    c, S = client
    pid = _seed_product(S)
    # 본인 것이 아닌(존재하지도 않는) scan_id → 귀속만 null로 떨구고 액션은 정상 적재.
    r = _act(c, pid, "link_clicked", scan_id="someone-elses-scan")
    assert r.status_code == 200
    assert _pickup(c).json()["card"]["stage"] == "purchase"


def _seed_user_scan(TestingSession, device: str) -> str:
    """device 소유의 '실재' Scan 1개를 시드하고 그 id를 돌려준다(IDOR 교차귀속 테스트용)."""
    s = TestingSession()
    try:
        u = User(device_id=device)
        s.add(u)
        s.flush()
        sc = Scan(user_id=u.id, is_face_visible=True, prompt_version="test")
        s.add(sc)
        s.commit()
        return sc.id
    finally:
        s.close()


def test_other_devices_real_scan_is_not_attributed(client):
    """IDOR(P0-D): device B가 device A의 '실재' scan_id로 액션을 적재해도 귀속은 null로 떨어진다.

    기존 forged 테스트는 '존재하지 않는' scan만 봤다. 여기선 진짜 남의 스캔으로 교차 귀속을 시도해도
    소유권 검사(Scan.user_id == 본인)에 걸려 scan_id가 null로 떨어지는지 — 즉 액션을 타인 스캔에
    엮을 수 없는지를 회귀로 못박는다. (취약 버전이라면 row.scan_id == victim_scan_id로 실패한다.)
    """
    c, S = client
    pid = _seed_product(S)
    victim_scan_id = _seed_user_scan(S, device="dev-victim")

    r = _act(c, pid, "link_clicked", scan_id=victim_scan_id, device="dev-attacker")
    assert r.status_code == 200

    # 적재된 attacker의 액션 행: scan_id는 None이어야 한다(타인 스캔 귀속 거부).
    s = S()
    try:
        rows = s.query(UserProductAction).all()
        assert len(rows) == 1
        assert rows[0].scan_id is None
    finally:
        s.close()


def test_pickup_empty_for_new_device(client):
    c, _ = client
    assert _pickup(c, device="dev-fresh").json()["card"] is None


def test_action_requires_device_id(client):
    c, S = client
    pid = _seed_product(S)
    r = c.post("/api/product-action", json={"product_id": pid, "action": "link_clicked", "axis": "skin"})
    assert r.status_code == 400


# --- 구매 루프 마일스톤 XP (핸드오프 §8, CP-11) -------------------------


def test_purchase_and_delivery_confirm_award_xp_once(client):
    c, S = client
    pid = _seed_product(S)
    # link_clicked는 0 XP
    assert _act(c, pid, "link_clicked").json()["xp_awarded"] == 0

    # purchase_confirmed = +20 (신규)
    r1 = _act(c, pid, "purchase_confirmed")
    assert r1.json()["xp_awarded"] == 20
    total_after_purchase = r1.json()["total_xp"]

    # 같은 액션 재호출(멱등) → 0 XP, total 그대로
    r1b = _act(c, pid, "purchase_confirmed")
    assert r1b.json()["xp_awarded"] == 0
    assert r1b.json()["total_xp"] == total_after_purchase

    # delivery_confirmed = +30 (신규)
    r2 = _act(c, pid, "delivery_confirmed")
    assert r2.json()["xp_awarded"] == 30
    assert r2.json()["total_xp"] == total_after_purchase + 30


def test_link_clicked_awards_no_xp(client):
    c, S = client
    pid = _seed_product(S)
    r = _act(c, pid, "link_clicked")
    assert r.json()["xp_awarded"] == 0
    assert r.json()["total_xp"] == 0


def test_progress_exposes_xp_bar_fields(client):
    c, S = client
    pid = _seed_product(S)
    _act(c, pid, "purchase_confirmed")  # +20 XP
    g = c.get("/api/progress", headers={"X-Device-Id": "dev-pa"})
    body = g.json()
    assert body["total_xp"] == 20
    assert body["xp_per_level"] == 100
    assert body["xp_into_level"] == 20  # 레벨 내 진척
