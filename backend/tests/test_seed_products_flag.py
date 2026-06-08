"""seed(include_products=False)는 참조데이터만 시드하고 제품은 건너뛴다(프로덕션 단일-출처 경로)."""
from __future__ import annotations

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.db import Base
from app.models.catalog import Product
from app.models.taxonomy import Axis
from app.seed import seed


def _session():
    eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(eng)
    return sessionmaker(bind=eng, future=True, expire_on_commit=False)()


def test_seed_without_products_skips_catalog_but_keeps_reference():
    s = _session()
    counts = seed(s, include_products=False)
    assert counts["products"] == 0
    assert s.scalar(select(func.count()).select_from(Product)) == 0
    # 참조데이터(축)는 그대로 시드된다.
    assert {a.code for a in s.scalars(select(Axis)).all()} == {"skin", "eyebrow"}


def test_seed_defaults_to_seeding_products():
    s = _session()
    counts = seed(s)  # 기본값 True — 기존 동작
    assert counts["products"] == 7
