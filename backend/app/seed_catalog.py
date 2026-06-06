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


if __name__ == "__main__":
    from app.db import SessionLocal

    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
    with SessionLocal() as s:
        print("catalog loaded:", load_catalog(s, path))
