"""seed_catalog_v3: 순수 변환 헬퍼 + 멱등 upsert(batch-1 12슬롯, 빈행 skip, https 접두)."""
from __future__ import annotations

from tests.conftest import file_backed_db
from app.models.catalog import Product
from app.seed_catalog_v3 import (
    BATCH1_SLOTS, SLOT_ROUTING, product_id_for, derive_axes, normalize_url, row_to_fields, seed_catalog_v3,
)


def test_product_id_rule():
    assert product_id_for("MO-OS", "T1") == "prod_skin_mo_os_t1"
    assert product_id_for("SE-H", "T3") == "prod_skin_se_h_t3"


def test_derive_axes_from_slot():
    assert derive_axes("CL-O") == ("O", "R")
    assert derive_axes("MO-OS") == ("O", "S")
    assert derive_axes("MO-DS") == ("D", "S")
    assert derive_axes("CL-S") == (None, "S")
    assert derive_axes("SU-D") == ("D", "R")
    assert derive_axes("SE-H") == (None, None)


def test_normalize_url_prefixes_https():
    assert normalize_url("coupang.com/vp/x").startswith("https://")
    assert normalize_url("https://x.com") == "https://x.com"
    assert normalize_url("  ") is None
    assert normalize_url(None) is None


def test_row_to_fields_skips_blank_and_non_batch1():
    base = {"슬롯ID": "CL-O", "티어": "T1", "제품명": "라곰 폼", "브랜드": "라곰",
            "핵심성분(요약)": "정제수", "가격(원)": 24600, "판매처": "올리브영",
            "제품링크(URL)": "coupang.com/x", "총점(자동)": 72}
    f = row_to_fields(base)
    assert f["id"] == "prod_skin_cl_o_t1"
    assert f["slot_id"] == "CL-O" and f["routing_code"] == "low_ph_sebum_control"
    assert f["brand"] == "라곰" and f["price_krw"] == 24600 and f["score100"] == 72
    assert f["source_url"].startswith("https://") and f["category"] == "CL-O"
    assert f["axis_oildry"] == "O" and f["axis_sens"] == "R"
    # 빈 제품명 → skip
    assert row_to_fields({**base, "제품명": None}) is None
    # 빈 URL → skip
    assert row_to_fields({**base, "제품링크(URL)": None}) is None
    # batch-2 슬롯 → skip
    assert row_to_fields({**base, "슬롯ID": "SE-P"}) is None


def test_seed_is_idempotent():
    rows = [
        {"슬롯ID": "SE-H", "티어": "T1", "제품명": "토리든 세럼", "브랜드": "토리든",
         "핵심성분(요약)": "정제수", "가격(원)": 16500, "판매처": "올리브영",
         "제품링크(URL)": "coupang.com/vp/x", "총점(자동)": 87},
    ]
    with file_backed_db() as (_ov, factory):
        s = factory()
        n1 = seed_catalog_v3(s, rows=rows)
        n2 = seed_catalog_v3(s, rows=rows)  # 재실행 = 갱신, 중복 행 없음
        got = list(s.scalars(__import__("sqlalchemy").select(Product).where(Product.slot_id == "SE-H")))
        assert n1 == 1 and n2 == 1 and len(got) == 1
        assert got[0].id == "prod_skin_se_h_t1" and got[0].source_url.startswith("https://")
        s.close()
