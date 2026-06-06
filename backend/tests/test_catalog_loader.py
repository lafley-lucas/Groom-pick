"""카탈로그 로더 (핸드오프 §2.1) 테스트. 순수 헬퍼 + 생성한 임시 xlsx 적재(멱등).

실제 docs/*.xlsx에 의존하지 않게 테스트 안에서 작은 워크북을 만들어 검증한다.
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register on Base.metadata
from app.db import Base
from app.models.catalog import Product
from app.seed_catalog import _pid, _price_krw, _truthy, load_catalog


def test_price_krw_extracts_first_number():
    assert _price_krw("₩27,480 (50ml×2)") == 27480
    assert _price_krw("₩900") == 900
    assert _price_krw("₩11,880 (35ml)") == 11880
    assert _price_krw(None) is None
    assert _price_krw("가격미정") is None


def test_truthy():
    assert _truthy("true") is True
    assert _truthy(True) is True
    assert _truthy("FALSE") is False
    assert _truthy(None) is False


def test_pid_is_stable_for_same_name_but_differs_by_name():
    a = _pid("skin", "cleansing", "독도 클렌저")
    assert a == _pid("skin", "cleansing", "독도 클렌저")  # 가격 바꿔도 같은 id(멱등)
    assert a != _pid("skin", "cleansing", "다른 제품")


def _make_xlsx(tmp_path):
    openpyxl = pytest.importorskip("openpyxl")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "확정카탈로그"
    ws.append(["확정 카탈로그", None, None, None, None, None, None, None])  # R1
    ws.append(["설명", None, None, None, None, None, None, None])  # R2
    ws.append([None] * 8)  # R3
    ws.append(["axis", "category", "tier", "제품명", "price_band", "is_starter", "판매처", "edu_note"])  # R4 header
    ws.append(["eyebrow", "trimmer", "T1", "와이드눈썹칼", "₩900", "true", "올리브영", "결 방향으로 살살."])
    ws.append(["skin", "cleansing", "T1", "독도 클렌저", "₩15,000", "true", "올리브영", "약산성 저자극."])
    path = tmp_path / "cat.xlsx"
    wb.save(path)
    return path


@pytest.fixture
def session():
    eng = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(eng)
    S = sessionmaker(bind=eng, future=True, expire_on_commit=False)
    s = S()
    try:
        yield s
    finally:
        s.close()
        eng.dispose()


def test_load_catalog_inserts_then_upserts(tmp_path, session):
    path = _make_xlsx(tmp_path)

    r1 = load_catalog(session, path)
    assert r1 == {"created": 2, "updated": 0}
    assert session.scalar(select(func.count()).select_from(Product)) == 2

    eyebrow = session.scalar(select(Product).where(Product.category == "trimmer"))
    assert eyebrow.axis == "eyebrow"
    assert eyebrow.tier == "T1"
    assert eyebrow.price_band == "₩900"
    assert eyebrow.price_krw == 900
    assert eyebrow.is_starter is True
    assert eyebrow.vendor == "올리브영"
    assert eyebrow.source_url and eyebrow.source_url.startswith("https://")

    # 두 번째 적재 = 멱등(업데이트), 행 수 그대로
    r2 = load_catalog(session, path)
    assert r2 == {"created": 0, "updated": 2}
    assert session.scalar(select(func.count()).select_from(Product)) == 2
