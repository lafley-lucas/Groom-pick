"""slot 내부 제품 랭킹 — slot_id 단일 필터, 결정론(catalog v3 sync spec section 5).

핸드오프 §5: `WHERE slot_id=:slot AND source_url IS NOT NULL ORDER BY score100 DESC`.
axis/category 필터 금지(총점은 같은 slot 안에서만 비교 의미). MO-DS 등 score100 NULL 행이
있어 NULLS LAST + tier ASC + name 2차 정렬로 순서를 결정론화(§9). [0]=T1, [1]=T2, [2:]=rest.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.catalog import Product

_TIER = {"T1": 0, "T2": 1, "T3": 2}


def rank_slot_products(session: Session, slot_id: str) -> list[Product]:
    rows = list(session.scalars(
        select(Product).where(Product.slot_id == slot_id, Product.source_url.is_not(None))
    ))
    rows.sort(key=lambda p: (
        p.score100 is None,                 # NULL은 뒤로
        -(p.score100 or 0),                 # 점수 내림차순
        _TIER.get(p.tier or "T3", 3),       # 동점 tie: T1<T2<T3
        p.name or "",
    ))
    return rows
