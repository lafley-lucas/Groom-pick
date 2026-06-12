"""카탈로그 로더 (핸드오프 §2.1). 엑셀 '확정카탈로그' 시트 → products 멱등 적재.

mj가 엑셀에서 **가격/제품을 고치고 이 스크립트를 다시 돌리면 그대로 반영**된다(같은 id로 upsert).
  실행:  python -m app.seed_catalog [xlsx경로]
  기본:  docs/newlook_product_scoring.xlsx

이번 패스 = T1(확정카탈로그) 적재. T2/T3(카테고리 시트)는 후속 패스.
- price_band 는 엑셀의 표시 문자열("₩900") 그대로. price_krw 는 거기서 숫자만 뽑아 정렬용.
- 엑셀에 실제 구매 URL이 없어 source_url 은 제품명 네이버쇼핑 검색 링크로 채운다(나중에 엑셀에
  실제 URL 칸 추가 시 그걸 우선). #5: 광고/유료노출 컬럼 없음.
"""

from __future__ import annotations

import hashlib
import re
import sys
from pathlib import Path
from urllib.parse import quote

from sqlalchemy.orm import Session

from app.models.catalog import Product

DEFAULT_XLSX = Path(__file__).resolve().parents[2] / "docs" / "newlook_product_scoring.xlsx"
SHEET = "확정카탈로그"

# 카테고리 시트 → (axis, 카탈로그 카테고리 코드). 카테고리 코드는 recommendation_rules.json /
# main.py::_SKIN_STEP_TO_CATALOG_CATEGORY 와 일치해야 한다(시트의 한글/번호가 아니라 이 코드를 저장).
CATEGORY_SHEETS: dict[str, tuple[str, str]] = {
    "눈썹": ("eyebrow", "trimmer"),
    "피부①클렌징": ("skin", "gentle_cleanser"),
    "피부②진정": ("skin", "soothing"),
    "피부③스팟BHA": ("skin", "spot_bha"),
    "피부④보습올인원": ("skin", "moisturizer"),
    "피부⑤선스틱": ("skin", "sunscreen"),
    "피부⑥토너": ("skin", "toner"),
}


def _tier(cell: object) -> str | None:
    """'T2(전동 입문)' / '베이스 T1(...)' → 'T2'/'T1'. 못 찾으면 None."""
    if cell is None:
        return None
    m = re.search(r"T[123]", str(cell))
    return m.group(0) if m else None


def _rating(cell: object) -> float | None:
    """'★4.5 / 2,375' → 4.5. 평점 패턴(\\d.\\d) 없으면 None."""
    if cell is None:
        return None
    m = re.search(r"(\d\.\d)", str(cell))
    return float(m.group(1)) if m else None


def _score100(cell: object) -> int | None:
    if cell is None:
        return None
    m = re.search(r"\d{1,3}", str(cell))
    return int(m.group(0)) if m else None


def _price_krw(price_band: str | None) -> int | None:
    """'₩27,480 (50ml×2)' -> 27480. 첫 숫자 그룹만(용량/괄호 앞)."""
    if not price_band:
        return None
    m = re.search(r"[\d,]{2,}", price_band)
    return int(m.group(0).replace(",", "")) if m else None


def _truthy(v: object) -> bool:
    return str(v).strip().lower() in ("true", "1", "y", "yes") if v is not None else False


def _pid(axis: str, category: str, name: str) -> str:
    """이름 기반 결정론 id — 가격을 바꿔도 같은 행을 업데이트(멱등). 이름이 바뀌면 새 행."""
    h = hashlib.sha1(f"{axis}|{category}|{name}".encode("utf-8")).hexdigest()[:12]
    return f"prod_{h}"


def _search_url(name: str) -> str:
    return f"https://search.shopping.naver.com/search/all?query={quote(name)}"


def load_catalog(session: Session, xlsx_path: Path | str = DEFAULT_XLSX) -> dict:
    """확정카탈로그 시트를 읽어 products 테이블에 멱등 upsert. {created, updated} 반환."""
    import openpyxl  # seed/admin 전용 — 런타임 요청 경로엔 import되지 않음.

    wb = openpyxl.load_workbook(xlsx_path, data_only=True, read_only=True)
    ws = wb[SHEET]
    created = updated = 0
    # 행 5+ = 데이터 (행 4 = 헤더: axis, category, tier, 제품명, price_band, is_starter, 판매처, edu_note)
    for row in ws.iter_rows(min_row=5, values_only=True):
        cells = (list(row) + [None] * 8)[:8]
        axis, category, tier, name, price_band, is_starter, vendor, edu_note = cells
        if not (axis and category and name):
            continue
        axis = str(axis).strip()
        category = str(category).strip()
        name = str(name).strip()
        pid = _pid(axis, category, name)
        fields = dict(
            axis=axis,
            category=category,
            tier=(str(tier).strip() if tier else "T1"),
            name=name,
            price_band=(str(price_band).strip() if price_band else None),
            price_krw=_price_krw(str(price_band) if price_band is not None else None),
            is_starter=_truthy(is_starter),
            vendor=(str(vendor).strip() if vendor else None),
            edu_note=(str(edu_note).strip() if edu_note else None),
            source_url=_search_url(name),
        )
        existing = session.get(Product, pid)
        if existing is None:
            session.add(Product(id=pid, **fields))
            created += 1
        else:
            for k, v in fields.items():
                setattr(existing, k, v)
            updated += 1
    session.commit()
    wb.close()
    return {"created": created, "updated": updated}


def _find_col(header: list[str], *keys: str) -> int | None:
    """헤더 셀 중 keys 중 하나를 부분문자열로 포함하는 첫 컬럼 인덱스."""
    for j, name in enumerate(header):
        for k in keys:
            if k in name:
                return j
    return None


def load_category_sheets(session: Session, xlsx_path: Path | str = DEFAULT_XLSX) -> dict:
    """CATEGORY_SHEETS의 6개 시트에서 모든 티어(T1/T2/T3)를 products에 멱등 upsert.

    헤더 행은 '제품명'+'티어'를 포함하는 행으로 자동 탐지(시트마다 위치가 다름). 컬럼은 헤더명으로
    매핑(위치 하드코딩 금지). 제품명이 비거나 '노란 칸'/'T1 ='로 시작하는 푸터를 만나면 그 시트 종료.
    필수 필드(name) 없으면 graceful skip — 절대 raise 안 함.
    """
    import openpyxl  # seed/admin 전용

    wb = openpyxl.load_workbook(xlsx_path, data_only=True, read_only=True)
    created = updated = 0
    for sheet_name, (axis, category) in CATEGORY_SHEETS.items():
        if sheet_name not in wb.sheetnames:
            continue
        ws = wb[sheet_name]
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        # 헤더 행 탐지
        hidx = None
        header: list[str] = []
        for i, r in enumerate(rows):
            cells = [str(c).strip() if c is not None else "" for c in r]
            if "제품명" in cells and any("티어" in c for c in cells):
                hidx, header = i, cells
                break
        if hidx is None:
            continue
        c_name = _find_col(header, "제품명")
        c_tier = _find_col(header, "티어")
        c_price = _find_col(header, "확인가격")
        c_score = _find_col(header, "score100")
        c_review = _find_col(header, "리뷰수", "평점")
        c_vendor = _find_col(header, "판매처")
        c_edu = _find_col(header, "edu_note")
        c_link = _find_col(header, "링크", "url", "URL")  # 실제 구매 URL(있으면 검색링크보다 우선)
        # 작업 5: 제품 미리보기 썸네일 URL(있으면). 엑셀에 'image_url'(또는 '이미지'/'사진') 컬럼을
        # 추가하면 자동 적재된다. 없으면 None → 프론트가 썸네일 없이 텍스트만 그린다(graceful).
        c_image = _find_col(header, "image_url", "이미지", "image", "사진")

        def cell(row: list, j: int | None):
            return row[j] if (j is not None and j < len(row)) else None

        for row in rows[hidx + 1:]:
            raw_name = cell(row, c_name)
            name = str(raw_name).strip() if raw_name is not None else ""
            if not name:
                continue
            if name.startswith("노란 칸") or name.startswith("T1 ") or name.startswith("T1="):
                break  # 푸터
            tier = _tier(cell(row, c_tier)) or "T3"
            price_raw = cell(row, c_price)
            price_krw = _price_krw(str(price_raw)) if price_raw is not None else None
            price_band = f"₩{price_krw:,}" if price_krw else None
            review_raw = cell(row, c_review)
            review_signal = str(review_raw).strip() if review_raw is not None else None
            edu_raw = cell(row, c_edu)
            vendor_raw = cell(row, c_vendor)
            # 실제 구매 링크(엑셀 '링크' 칸)가 http(s)면 그걸 쓰고, 없으면 제품명 네이버쇼핑 검색으로 폴백.
            link_raw = cell(row, c_link)
            real_link = str(link_raw).strip() if link_raw is not None else ""
            source_url = real_link if real_link.startswith("http") else _search_url(name)
            pid = _pid(axis, category, name)
            fields = dict(
                axis=axis,
                category=category,
                tier=tier,
                name=name,
                price_band=price_band,
                price_krw=price_krw,
                is_starter=(tier == "T1"),
                vendor=(str(vendor_raw).strip() if vendor_raw else None),
                review_signal=review_signal,
                rating=_rating(review_raw),
                score100=_score100(cell(row, c_score)),
                edu_note=(str(edu_raw).strip() if edu_raw else None),
                source_url=source_url,
                image_url=(
                    str(img_raw).strip()
                    if (img_raw := cell(row, c_image)) not in (None, "")
                    else None
                ),
            )
            existing = session.get(Product, pid)
            if existing is None:
                session.add(Product(id=pid, **fields))
                created += 1
            else:
                for k, v in fields.items():
                    setattr(existing, k, v)
                updated += 1
    session.commit()
    wb.close()
    return {"created": created, "updated": updated}


if __name__ == "__main__":
    from app.db import SessionLocal
    from app.seed import seed

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
    with SessionLocal() as s:
        # 참조데이터(제품 제외) → 엑셀 카테고리 시트(전체 카탈로그) = 단일 출처, 중복 없음.
        ref = seed(s, include_products=False)
        cat = load_category_sheets(s, path)
        print("seeded reference:", ref)
        print("catalog loaded:", cat)
