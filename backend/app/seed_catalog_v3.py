"""v3 slot 카탈로그 시드 (catalog v3 sync spec section 3). 멱등 upsert, batch-1 12슬롯만.

groompick_catalog_v3.xlsx `03_카탈로그` 시트를 읽어 products에 upsert. purchase_url은
기존 source_url로 적재(http 미시작 시 https 접두). scan의 category 어휘와 안 겹치도록
새 slot 행의 category는 slot_id로 채운다. score/가격 계산은 시트 자동수식 소관(코드 무개입).
"""
from __future__ import annotations

from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.catalog import Product

# 핸드오프 §3: batch-1 slot_id -> routing_code
SLOT_ROUTING: dict[str, str] = {
    "CL-O": "low_ph_sebum_control",
    "CL-S": "gentle_cream_milk",
    "TO-O": "hydra_toner_pore",
    "TO-S": "hydra_toner_gentle",
    "MO-O": "gel_fluid_oil_free",
    "MO-OS": "light_barrier_gelcream_soothe",
    "MO-D": "rich_barrier_ceramide",
    "MO-DS": "rich_barrier_ceramide_soothe",
    "SU-O": "sunscreen_oil_free",
    "SU-D": "sunscreen_moist",
    "SU-S": "sunscreen_mineral",
    "SE-H": "hydration_boost",
}
BATCH1_SLOTS = set(SLOT_ROUTING)


def product_id_for(slot_id: str, tier: str) -> str:
    return f"prod_skin_{slot_id.lower().replace('-', '_')}_{tier.lower()}"


def derive_axes(slot_id: str) -> tuple[Optional[str], Optional[str]]:
    """slot_id -> (axis_oildry, axis_sens). 분석용 파생(필터 금지). 핸드오프 §2."""
    oildry = "O" if slot_id.endswith("-O") or slot_id.endswith("-OS") else (
        "D" if slot_id.endswith("-D") or slot_id.endswith("-DS") else None)
    if slot_id.endswith(("-S", "-OS", "-DS")):
        sens = "S"
    elif slot_id.endswith(("-O", "-D")):
        sens = "R"
    else:  # SE-H 등
        sens = None
    return oildry, sens


def normalize_url(raw: Optional[str]) -> Optional[str]:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    return s if s.startswith("http") else f"https://{s}"


def _int_or_none(v) -> Optional[int]:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def row_to_fields(row: dict) -> Optional[dict]:
    """03_카탈로그 한 행(dict, 헤더명 키) -> products 컬럼 dict. skip이면 None."""
    slot_id = (row.get("슬롯ID") or "").strip()
    if slot_id not in BATCH1_SLOTS:
        return None
    name = (row.get("제품명") or "").strip()
    url = normalize_url(row.get("제품링크(URL)"))
    if not name or not url:   # 빈 자리표시 행(MO-D/MO-DS T3 등) skip
        return None
    tier = (row.get("티어") or "").strip()
    oildry, sens = derive_axes(slot_id)
    return {
        "id": product_id_for(slot_id, tier),
        "axis": "skin",
        "category": slot_id,          # NOT NULL 충족 + scan 어휘 미충돌
        "slot_id": slot_id,
        "routing_code": SLOT_ROUTING[slot_id],
        "tier": tier or None,
        "name": name,
        "brand": (row.get("브랜드") or None),
        "ingredients": (row.get("핵심성분(요약)") or None),
        "price_krw": _int_or_none(row.get("가격(원)")),
        "vendor": (row.get("판매처") or None),
        "source_url": url,
        "score100": _int_or_none(row.get("총점(자동)")),
        "axis_oildry": oildry,
        "axis_sens": sens,
        "edu_note": None,             # mj 추후 작성 — 노출 게이트 아님
    }


def _read_rows(xlsx_path: str) -> list[dict]:
    import openpyxl
    wb = openpyxl.load_workbook(xlsx_path, data_only=True, read_only=True)
    ws = wb["03_카탈로그"]
    it = ws.iter_rows(values_only=True)
    header = [str(c).strip() if c is not None else "" for c in next(it)]
    return [dict(zip(header, r)) for r in it]


def seed_catalog_v3(session: Session, xlsx_path: Optional[str] = None, rows: Optional[list[dict]] = None) -> int:
    """batch-1 12슬롯 upsert(멱등). rows 직접 주입 가능(테스트). 반환=upsert 행수."""
    src = rows if rows is not None else _read_rows(xlsx_path)
    n = 0
    for raw in src:
        fields = row_to_fields(raw)
        if fields is None:
            continue
        existing = session.get(Product, fields["id"])
        if existing is None:
            session.add(Product(**fields))
        else:
            for k, v in fields.items():
                if k != "id":
                    setattr(existing, k, v)
        n += 1
    session.commit()
    return n


if __name__ == "__main__":  # 수동 실행: python -m app.seed_catalog_v3
    from app.db import SessionLocal
    path = "../docs/groompick_catalog_v3.xlsx"
    with SessionLocal() as s:
        count = seed_catalog_v3(s, xlsx_path=path)
        print(f"seeded/updated {count} products")
