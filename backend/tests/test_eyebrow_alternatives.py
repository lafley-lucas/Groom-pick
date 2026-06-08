"""눈썹 대안: _resolve_tiered_products(eyebrow,trimmer) tier 정렬 + 스캔 payload eyebrow_alternatives."""
from __future__ import annotations

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.db import Base
from app.main import _resolve_tiered_products
from app.models.catalog import Product


def _session():
    eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(eng)
    return sessionmaker(bind=eng, future=True, expire_on_commit=False)()


def _add(s, name, tier, score, edu="설명"):
    s.add(Product(id=name, name=name, axis="eyebrow", category="trimmer",
                  tier=tier, score100=score, is_starter=(tier == "T1"), edu_note=edu))


def test_resolve_tiered_orders_by_tier_then_score():
    s = _session()
    _add(s, "칼T1", "T1", 90)
    _add(s, "전동T2", "T2", 92)
    _add(s, "가위T3", "T3", 82)
    s.flush()
    primary, alt, rest = _resolve_tiered_products(s, "eyebrow", "trimmer")
    assert primary["name"] == "칼T1"      # T1 먼저
    assert alt["name"] == "전동T2"         # 그 다음 T2
    assert [r["name"] for r in rest] == ["가위T3"]


def test_resolve_tiered_excludes_no_edu_note():
    s = _session()
    _add(s, "칼T1", "T1", 90)
    _add(s, "노트없음", "T2", 99, edu="")   # edu_note 없으면 노출 제외
    s.flush()
    primary, alt, rest = _resolve_tiered_products(s, "eyebrow", "trimmer")
    assert primary["name"] == "칼T1"
    assert alt is None and rest == []
