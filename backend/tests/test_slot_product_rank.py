"""slot 랭커 — slot_id 단일 필터 + source_url NOT NULL + score DESC(NULLS LAST) 결정론."""
from __future__ import annotations

from tests.conftest import file_backed_db
from app.models.catalog import Product
from app.services.slot_product_rank import rank_slot_products


def _p(pid, slot, tier, score, url="https://x.com/1"):
    return Product(id=pid, name=pid, axis="skin", category=slot, slot_id=slot,
                   tier=tier, score100=score, source_url=url)


def test_filters_by_slot_and_url_and_orders_by_score():
    with file_backed_db() as (_ov, factory):
        s = factory()
        s.add_all([
            _p("a", "CL-O", "T2", 67),
            _p("b", "CL-O", "T1", 72),
            _p("c", "CL-O", "T3", 67, url=None),   # url 없음 -> 제외
            _p("d", "TO-O", "T1", 99),             # 다른 slot -> 제외
        ])
        s.commit()
        got = [p.id for p in rank_slot_products(s, "CL-O")]
        assert got == ["b", "a"]                   # 72 > 67, url 없는 c 제외
        assert rank_slot_products(s, "NOPE") == []
        s.close()


def test_null_score_sorts_last_deterministic_tiebreak():
    with file_backed_db() as (_ov, factory):
        s = factory()
        s.add_all([
            _p("t1", "MO-DS", "T1", None),
            _p("t2", "MO-DS", "T2", None),
            _p("hi", "MO-DS", "T3", 80),
        ])
        s.commit()
        got = [p.id for p in rank_slot_products(s, "MO-DS")]
        assert got == ["hi", "t1", "t2"]           # 점수 있는 게 먼저, NULL은 tier ASC로 안정
        assert got == [p.id for p in rank_slot_products(s, "MO-DS")]  # 결정론
        s.close()
