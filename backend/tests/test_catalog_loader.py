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
from app.seed_catalog import _pid, _price_krw, _truthy, load_catalog, _tier, _rating, load_category_sheets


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


def test_tier_extracts_T_code():
    assert _tier("T2(전동 입문)") == "T2"
    assert _tier("베이스 T1(디폴트·선크림)") == "T1"
    assert _tier("T3(남성용)") == "T3"
    assert _tier(None) is None
    assert _tier("디폴트") is None


def test_rating_extracts_first_decimal():
    assert _rating("★4.5 / 2,375") == 4.5
    assert _rating("올영4.8/리뷰28만↑") == 4.8
    assert _rating("리뷰 40") is None
    assert _rating(None) is None


def _make_category_xlsx(tmp_path):
    """카테고리 시트(눈썹) 레이아웃을 흉내낸 합성 워크북: 제목/설명/헤더/데이터/푸터."""
    openpyxl = pytest.importorskip("openpyxl")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "눈썹"
    ws.append(["눈썹", None, None, None, None, None, None, None, None, None])  # R1 제목
    ws.append(["설명 줄", None, None, None, None, None, None, None, None, None])  # R2
    ws.append(["#", "제품명", "티어", "안전성", "score100\n(자동)", "확인가격",
               "리뷰수/평점", "판매처", "단독?", "edu_note (직접 작성)"])  # R3 헤더
    ws.append([1, "와이드눈썹칼", "T1(디폴트)", 5, 90, 900,
               "올영 자체 PB", "올리브영", "단독", "결 방향으로 살살."])
    ws.append([5, "홈플래닛 전동 눈썹 정리기 YT-ET001", "T2(전동 입문)", 5, 92, 6490,
               "★4.5 / 1,243", "쿠팡(로켓)", "X", "칼이 무서우면 전동부터."])
    ws.append(["노란 칸 = 입력", None, None, None, None, None, None, None, None, None])  # 푸터
    path = tmp_path / "cat_sheets.xlsx"
    wb.save(path)
    return path


def test_load_category_sheets_uses_link_column_when_present(tmp_path, session):
    """엑셀에 '링크' 칸의 실제 URL이 있으면 source_url로 쓰고, 비면 네이버 검색으로 폴백."""
    openpyxl = pytest.importorskip("openpyxl")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "눈썹"
    ws.append(["눈썹", None, None, None, None])
    ws.append(["설명", None, None, None, None])
    ws.append(["#", "제품명", "티어", "edu_note (직접 작성)", "링크"])
    ws.append([1, "링크있음칼", "T1", "메모", "https://shop.example.com/real"])
    ws.append([2, "링크없음칼", "T2", "메모", None])
    path = tmp_path / "link.xlsx"
    wb.save(path)

    load_category_sheets(session, path)
    with_link = session.scalar(select(Product).where(Product.name == "링크있음칼"))
    no_link = session.scalar(select(Product).where(Product.name == "링크없음칼"))
    assert with_link.source_url == "https://shop.example.com/real"  # 실제 URL 우선
    assert "search.shopping.naver.com" in no_link.source_url          # 빈 칸은 검색 폴백


def test_load_category_sheets_loads_all_tiers_with_correct_vocab(tmp_path, session):
    path = _make_category_xlsx(tmp_path)
    res = load_category_sheets(session, path)
    assert res["created"] == 2

    trimmers = session.scalars(
        select(Product).where(Product.axis == "eyebrow", Product.category == "trimmer")
    ).all()
    assert len(trimmers) == 2

    electric = session.scalar(select(Product).where(Product.name.like("%전동 눈썹 정리기%")))
    assert electric is not None
    assert electric.axis == "eyebrow"
    assert electric.category == "trimmer"   # 카탈로그 어휘(룰과 일치)
    assert electric.tier == "T2"
    assert electric.is_starter is False     # T1만 starter
    assert electric.price_krw == 6490
    assert electric.price_band == "₩6,490"
    assert electric.score100 == 92
    assert electric.rating == 4.5
    assert electric.vendor == "쿠팡(로켓)"
    assert electric.edu_note == "칼이 무서우면 전동부터."

    # 멱등 재실행
    res2 = load_category_sheets(session, path)
    assert res2["created"] == 0
    assert session.scalar(select(func.count()).select_from(Product)) == 2


def test_category_sheets_includes_toner_mapping():
    from app.seed_catalog import CATEGORY_SHEETS
    assert CATEGORY_SHEETS.get("피부⑥토너") == ("skin", "toner")


def test_toner_sheet_loads_as_skin_toner(tmp_path, session):
    openpyxl = pytest.importorskip("openpyxl")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "피부⑥토너"
    ws.append(["토너", None, None, None])
    ws.append(["설명", None, None, None])
    ws.append(["#", "제품명", "티어", "edu_note (직접 작성)"])
    ws.append([1, "테스트 토너", "T1", "수분결 정돈"])
    path = tmp_path / "toner.xlsx"
    wb.save(path)

    load_category_sheets(session, path)
    p = session.scalar(select(Product).where(Product.name == "테스트 토너"))
    assert p is not None
    assert p.axis == "skin"
    assert p.category == "toner"
    assert p.tier == "T1"
