# v3 slot 카탈로그 ↔ 설문 연결 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 바우만 설문(퀵 12문항 + 정밀 64문항) 결과를 v3 slot 카탈로그와 연결해 결과화면에 실제 구매 가능한 제품 카드를 노출한다.

**Architecture:** 기존 category 기반 경로(scan/셀피)는 불변으로 두고, `slot_id` 기반 병렬 라우팅/랭킹을 신규 추가한다. pole → slot 리졸버(순수) → slot 랭커(DB) → 두 설문 엔드포인트 배선 → 프론트 카드/태그 렌더. SE-H(수분세럼)는 엔진 무수정으로 애플리케이션 레이어에서 신호 파생(퀵=q2 플래그, 정밀=OD_10 원답).

**Tech Stack:** FastAPI + SQLAlchemy 2.0 (Mapped) + Alembic, SQLite(test)/Supabase Postgres(prod), pytest; React + Vite + TypeScript.

## Global Constraints

- **범위**: batch 1 = 12슬롯 `CL-O, CL-S, TO-O, TO-S, MO-O, MO-OS, MO-D, MO-DS, SU-O, SU-D, SU-S, SE-H`. batch 2(`SE-P, SE-WR, SE-WS, SO-S, SP-O, OIL-D`)는 slot 예약만, 라우팅 OFF, 시드 skip.
- **불변(수정 금지)**: scan 경로(`map_skin_steps`, `rank_products`, `_skin_step_payload`, category 어휘 제품), 채점 엔진(`baumann_engine.score`, `score_baumann`, instrument JSON), 기존 `resolve_routine`(category, care_directions용으로 계속 사용).
- **문서 반영**: `purchase_url` → 기존 `source_url` 재사용(새 URL 컬럼 없음). `edu_note DROP NOT NULL`은 이미 nullable → 스킵.
- **불변식**: 결과화면에 `type_code`·별명(퀵)·점수 헤드라인(M5)·진단 언어 비노출. 링크아웃 외 판매동선 금지. 크롤링 금지(가격·리뷰 시트값). #5 광고/유료노출 컬럼 절대 추가 금지.
- **ADDON_ENABLED = {"SE-H"}** — batch 2 확장은 이 집합에 추가만(주석처리 금지).
- **id 규칙**: `prod_skin_{slot_id 소문자, '-'→'_'}_{tier 소문자}`. 예 `prod_skin_mo_os_t1`.
- **테스트 실행**: `cd backend` 후 `.venv/Scripts/python.exe -m pytest tests/<file> -v` (conftest가 `app`·`tests` 임포트를 요구 → cwd=backend). 프론트 검증: `cd frontend && npm run build`(타입체크).
- **커밋**: 태스크마다 1커밋. 스테이징은 해당 파일만(blanket `git add -A` 금지). 커밋 메시지 말미:
  `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`
- **브랜치**: `feat/catalog-v3-survey-sync` (스펙 커밋 존재).

---

### Task 1: 마이그레이션 0016 + Product 모델 컬럼

**Files:**
- Create: `backend/migrations/versions/0016_product_slot_catalog.py`
- Modify: `backend/app/models/catalog.py` (Product 클래스, `score100` 아래에 컬럼 추가)
- Test: `backend/tests/test_migration_0016.py`

**Interfaces:**
- Produces: `Product.slot_id`, `Product.routing_code`, `Product.brand`, `Product.axis_oildry`, `Product.axis_sens`, `Product.ingredients` (전부 `Optional[str]`). DB 인덱스 `idx_products_slot`.

- [ ] **Step 1: Write the failing test**

`backend/tests/test_migration_0016.py`:
```python
"""0016: products에 slot 카탈로그 컬럼 6종 + 인덱스 추가(가산·scan 무손상)."""
from __future__ import annotations

from sqlalchemy import create_engine, inspect
from alembic.config import Config
from alembic import command
import os


def test_upgrade_head_adds_slot_columns(tmp_path):
    db = tmp_path / "mig.db"
    url = f"sqlite:///{db}"
    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "head")
    insp = inspect(create_engine(url))
    cols = {c["name"] for c in insp.get_columns("products")}
    assert {"slot_id", "routing_code", "brand", "axis_oildry", "axis_sens", "ingredients"} <= cols
    idx = {i["name"] for i in insp.get_indexes("products")}
    assert "idx_products_slot" in idx


def test_model_has_slot_fields():
    from app.models.catalog import Product
    for f in ("slot_id", "routing_code", "brand", "axis_oildry", "axis_sens", "ingredients"):
        assert hasattr(Product, f)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_migration_0016.py -v`
Expected: FAIL (`idx_products_slot` 없음 / `Product`에 `slot_id` 속성 없음).

- [ ] **Step 3: Write the migration**

`backend/migrations/versions/0016_product_slot_catalog.py`:
```python
"""product slot catalog - v3 slot routing fields (catalog v3 sync spec section 2)

Additive + nullable. scan (category-vocab) path untouched. purchase_url reuses the
existing source_url column (no new url column). edu_note is already nullable so the
handoff's DROP NOT NULL is a no-op and is skipped. batch_alter_table keeps SQLite
(test) in sync with Postgres (prod). ASCII-only comments (past cp949 console crash).

Revision ID: 0016_product_slot_catalog
Revises: 0015_user_baumann_type
Create Date: 2026-07-05
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0016_product_slot_catalog"
down_revision: Union[str, None] = "0015_user_baumann_type"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("products") as b:
        b.add_column(sa.Column("slot_id", sa.Text(), nullable=True))
        b.add_column(sa.Column("routing_code", sa.Text(), nullable=True))
        b.add_column(sa.Column("brand", sa.Text(), nullable=True))
        b.add_column(sa.Column("axis_oildry", sa.Text(), nullable=True))
        b.add_column(sa.Column("axis_sens", sa.Text(), nullable=True))
        b.add_column(sa.Column("ingredients", sa.Text(), nullable=True))
    op.create_index("idx_products_slot", "products", ["slot_id"])


def downgrade() -> None:
    op.drop_index("idx_products_slot", table_name="products")
    with op.batch_alter_table("products") as b:
        b.drop_column("ingredients")
        b.drop_column("axis_sens")
        b.drop_column("axis_oildry")
        b.drop_column("brand")
        b.drop_column("routing_code")
        b.drop_column("slot_id")
```

- [ ] **Step 4: Add the model columns**

In `backend/app/models/catalog.py`, immediately after the `score100` line (currently line 51), add:
```python
    # v3 slot 카탈로그(catalog v3 sync). scan은 기존 category를 계속 쓴다 — 여긴 병렬 축.
    slot_id: Mapped[Optional[str]] = mapped_column(Text, nullable=True, index=True)  # 'CL-O'
    routing_code: Mapped[Optional[str]] = mapped_column(Text, nullable=True)          # 'low_ph_sebum_control'
    brand: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    axis_oildry: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # slot 파생, 분석용(필터 금지)
    axis_sens: Mapped[Optional[str]] = mapped_column(Text, nullable=True)    # slot 파생, 분석용(필터 금지)
    ingredients: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # 핵심성분(요약)
```
(`Text` and `Optional` are already imported in this file.)

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_migration_0016.py -v`
Expected: PASS (both tests).

- [ ] **Step 6: Regression — full migration chain still round-trips**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/ -k "migration or model" -v`
Expected: PASS (no orphaned head; `upgrade head` clean).

- [ ] **Step 7: Commit**

```bash
git add backend/migrations/versions/0016_product_slot_catalog.py backend/app/models/catalog.py backend/tests/test_migration_0016.py
git commit -m "feat(catalog): migration 0016 + Product slot fields (additive, scan-safe)

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 2: 시드 스크립트 `seed_catalog_v3.py`

**Files:**
- Create: `backend/app/seed_catalog_v3.py`
- Test: `backend/tests/test_seed_catalog_v3.py`

**Interfaces:**
- Produces:
  - `SLOT_ROUTING: dict[str, str]` — batch-1 slot_id → routing_code (핸드오프 §3).
  - `BATCH1_SLOTS: set[str]` — 12 슬롯.
  - `product_id_for(slot_id: str, tier: str) -> str`
  - `derive_axes(slot_id: str) -> tuple[Optional[str], Optional[str]]` — (axis_oildry, axis_sens)
  - `normalize_url(raw: str | None) -> str | None` — https 자동접두, 빈 값 None
  - `row_to_fields(row: dict) -> dict | None` — 03시트 한 행 → products 컬럼 dict(또는 skip이면 None)
  - `seed_catalog_v3(session, xlsx_path: str) -> int` — upsert, 반환=upsert 행수
- Consumes: `openpyxl`(backend/.venv에 설치 확인됨), `app.models.catalog.Product`.

- [ ] **Step 1: Write the failing test**

`backend/tests/test_seed_catalog_v3.py`:
```python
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_seed_catalog_v3.py -v`
Expected: FAIL (`app.seed_catalog_v3` 없음).

- [ ] **Step 3: Write the seed script**

`backend/app/seed_catalog_v3.py`:
```python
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
```
(`SessionLocal` 심볼명이 `app.db`에서 다르면 해당 파일의 세션 팩토리명으로 맞춘다 — `__main__` 블록만 영향.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_seed_catalog_v3.py -v`
Expected: PASS (5 tests).

- [ ] **Step 5: Smoke-run against the real workbook (manual, no commit of output)**

Run: `cd backend && .venv/Scripts/python.exe -c "import openpyxl; from app.seed_catalog_v3 import row_to_fields, _read_rows; rows=_read_rows('../docs/groompick_catalog_v3.xlsx'); got=[f for r in rows if (f:=row_to_fields(r))]; print(len(got),'seedable'); print(sorted({f['slot_id'] for f in got}))"`
Expected: `seedable` 행이 나오고 slot 집합이 batch-1 12개 이하(정확히 채워진 슬롯만; MO-D/MO-DS T3 제외로 ~34행 내외), batch-2 슬롯(SE-P 등) 미포함.

- [ ] **Step 6: Commit**

```bash
git add backend/app/seed_catalog_v3.py backend/tests/test_seed_catalog_v3.py
git commit -m "feat(catalog): seed_catalog_v3 (batch-1 12 slots, idempotent, https prefix)

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 3: slot 리졸버 `slot_routine.py`

**Files:**
- Create: `backend/app/services/slot_routine.py`
- Test: `backend/tests/test_slot_routine.py`

**Interfaces:**
- Produces:
  - `ADDON_ENABLED: set[str]` = `{"SE-H"}`
  - `resolve_base_slots(poles: dict) -> list[str]` (`[CL, TO, MO, SU]`)
  - `resolve_addon_slots(poles: dict, signals: dict) -> list[str]`
  - `compose_routine_slots(base: list[str], addon: list[str]) -> list[str]` (SE-H를 토너 다음 삽입)
  - `slot_label(slot: str) -> str`, `slot_time(slot: str) -> str`
  - `effect_tags_for_poles(poles: dict) -> list[str]`
  - `derive_dehydrated_64(poles: dict, answers: list[dict]) -> bool`

- [ ] **Step 1: Write the failing test**

`backend/tests/test_slot_routine.py`:
```python
"""slot 리졸버 — 16타입 pole -> base 4슬롯, SE-H 게이트/순서, 효과태그, 64문항 수부지 파생."""
import pytest

from app.services.slot_routine import (
    ADDON_ENABLED, resolve_base_slots, resolve_addon_slots, compose_routine_slots,
    slot_label, slot_time, effect_tags_for_poles, derive_dehydrated_64,
)


def _poles(code):  # "OSNT" -> {OD:O, SR:S, PN:N, WT:T}
    return {"OD": code[0], "SR": code[1], "PN": code[2], "WT": code[3]}


@pytest.mark.parametrize("code,expected", [
    ("OSNT", ["CL-S", "TO-S", "MO-OS", "SU-S"]),   # 지성+민감
    ("ORPW", ["CL-O", "TO-O", "MO-O", "SU-O"]),    # 지성+저항
    ("DRNT", ["CL-S", "TO-S", "MO-D", "SU-D"]),    # 건성+저항
    ("DSPW", ["CL-S", "TO-S", "MO-DS", "SU-S"]),   # 건성+민감
])
def test_base_slots_match_typemap(code, expected):
    assert resolve_base_slots(_poles(code)) == expected


def test_seh_gated_by_dehydrated_signal():
    assert resolve_addon_slots(_poles("ORPW"), {"dehydrated": True}) == ["SE-H"]
    assert resolve_addon_slots(_poles("ORPW"), {"dehydrated": False}) == []
    assert resolve_addon_slots(_poles("ORPW"), {}) == []
    assert "SE-H" in ADDON_ENABLED


def test_compose_inserts_seh_after_toner():
    base = ["CL-O", "TO-O", "MO-O", "SU-O"]
    assert compose_routine_slots(base, ["SE-H"]) == ["CL-O", "TO-O", "SE-H", "MO-O", "SU-O"]
    assert compose_routine_slots(base, []) == base


def test_label_and_time():
    assert slot_label("CL-O") == "클렌징" and slot_label("SE-H") == "수분세럼"
    assert slot_time("SU-S") == "am" and slot_time("CL-O") == "both" and slot_time("SE-H") == "both"


def test_effect_tags_from_poles_dedup_ordered():
    tags = effect_tags_for_poles(_poles("ORPW"))
    assert tags[0] == "#개기름컷"          # O 우선(OD 먼저)
    assert len(tags) == len(set(tags))     # 중복 제거
    assert "#잡티톤케어" in tags            # P


def test_derive_dehydrated_64():
    ans = [{"question_id": "OD_10", "option_id": "b"}, {"question_id": "SR_01", "option_id": "a"}]
    assert derive_dehydrated_64({"OD": "O"}, ans) is True     # 지성 + 수부지 응답
    assert derive_dehydrated_64({"OD": "D"}, ans) is False    # 건성이면 아님
    assert derive_dehydrated_64({"OD": "O"}, [{"question_id": "OD_10", "option_id": "a"}]) is False
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_slot_routine.py -v`
Expected: FAIL (`app.services.slot_routine` 없음).

- [ ] **Step 3: Write the resolver**

`backend/app/services/slot_routine.py`:
```python
"""pole 기반 slot 라우팅(base+addon) — 순수·결정론(catalog v3 sync spec section 4).

baumann_routine.py(category 어휘)와 병렬 공존. 여긴 slot_id를 낸다. SE-H(수분세럼)는
ADDON_ENABLED에 있고 dehydrated 신호가 있을 때만. 신호원은 애플리케이션 레이어에서 파생
(퀵=q2 flag, 정밀=OD_10 원답) — 엔진 무수정.
"""
from __future__ import annotations

from app.services.baumann_engine import load_instrument

ADDON_ENABLED = {"SE-H"}   # batch 2 확장은 여기에 추가만(주석처리 금지)

_LABEL = {"CL": "클렌징", "TO": "토너", "MO": "보습", "SU": "선크림"}
_TIME = {"CL": "both", "TO": "both", "MO": "both", "SU": "am"}


def resolve_base_slots(poles: dict) -> list[str]:
    oily = poles["OD"] == "O"
    sens = poles["SR"] == "S"
    cleanser = "CL-O" if (oily and not sens) else "CL-S"
    toner = "TO-O" if (oily and not sens) else "TO-S"
    moist = ("MO-OS" if (oily and sens) else
             "MO-O" if oily else
             "MO-DS" if sens else "MO-D")
    suncream = "SU-S" if sens else ("SU-O" if oily else "SU-D")
    return [cleanser, toner, moist, suncream]      # 순서 고정 CL->TO->MO->SU


def resolve_addon_slots(poles: dict, signals: dict) -> list[str]:
    add: list[str] = []
    if "SE-H" in ADDON_ENABLED and signals.get("dehydrated"):
        add.append("SE-H")
    return add


def compose_routine_slots(base: list[str], addon: list[str]) -> list[str]:
    """SE-H 활성 시 토너(index1) 다음에 삽입 -> [CL, TO, SE-H, MO, SU]."""
    out = list(base)
    if "SE-H" in addon:
        out.insert(2, "SE-H")
    return out


def slot_label(slot: str) -> str:
    return "수분세럼" if slot == "SE-H" else _LABEL[slot.split("-")[0]]


def slot_time(slot: str) -> str:
    return "both" if slot == "SE-H" else _TIME[slot.split("-")[0]]


def effect_tags_for_poles(poles: dict) -> list[str]:
    """pole -> 효과태그(노출용). 64문항 instrument의 user_facing_tags 재사용(pole 키 공용)."""
    tags_map = load_instrument("baumann_male_64")["routing"]["user_facing_tags"]
    out: list[str] = []
    for ax in ("OD", "SR", "PN", "WT"):
        for t in tags_map.get(poles.get(ax), []):
            if t not in out:
                out.append(t)
    return out


def _answer_option(answers: list[dict], qid: str) -> str | None:
    for a in answers:
        if a.get("question_id") == qid:
            return a.get("option_id")
    return None


def derive_dehydrated_64(poles: dict, answers: list[dict]) -> bool:
    """정밀(64문항) 수부지 신호: 지성(OD=O) + OD_10='b'(수부지·겉기름 속당김). spec section 4."""
    return poles.get("OD") == "O" and _answer_option(answers, "OD_10") == "b"
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_slot_routine.py -v`
Expected: PASS (6 test functions / 4 param cases).

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/slot_routine.py backend/tests/test_slot_routine.py
git commit -m "feat(routine): slot 리졸버(pole->slot) + SE-H 게이트/순서 + 효과태그

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 4: slot 랭커 `slot_product_rank.py`

**Files:**
- Create: `backend/app/services/slot_product_rank.py`
- Test: `backend/tests/test_slot_product_rank.py`

**Interfaces:**
- Consumes: `Product.slot_id`, `Product.source_url`, `Product.score100`, `Product.tier` (Task 1).
- Produces: `rank_slot_products(session: Session, slot_id: str) -> list[Product]` (순수 read, 정렬 결정론, 빈 리스트 graceful).

- [ ] **Step 1: Write the failing test**

`backend/tests/test_slot_product_rank.py`:
```python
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_slot_product_rank.py -v`
Expected: FAIL (`app.services.slot_product_rank` 없음).

- [ ] **Step 3: Write the ranker**

`backend/app/services/slot_product_rank.py`:
```python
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_slot_product_rank.py -v`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/slot_product_rank.py backend/tests/test_slot_product_rank.py
git commit -m "feat(rank): slot_product_rank (slot_id 필터 + score DESC NULLS LAST 결정론)

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 5: `_product_card`에 brand/ingredients 추가

**Files:**
- Modify: `backend/app/main.py` (`_product_card`, 796–818 부근)
- Test: `backend/tests/test_product_card_fields.py`

**Interfaces:**
- Produces: `_product_card(product)` dict가 `brand`, `ingredients` 키를 추가로 포함(기존 키 불변).

- [ ] **Step 1: Write the failing test**

`backend/tests/test_product_card_fields.py`:
```python
"""_product_card가 slot 카탈로그의 brand/ingredients를 노출(기존 키 불변)."""
from app.main import _product_card
from app.models.catalog import Product


def test_card_includes_brand_and_ingredients():
    p = Product(id="prod_skin_cl_o_t1", name="라곰 폼", axis="skin", category="CL-O",
                slot_id="CL-O", brand="라곰", ingredients="정제수, 글리세린",
                price_krw=24600, source_url="https://x", vendor="올리브영")
    card = _product_card(p)
    assert card["brand"] == "라곰"
    assert card["ingredients"] == "정제수, 글리세린"
    assert card["price_band"] == "₩24,600"   # 기존 동작 유지
    assert card["source_url"] == "https://x"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_product_card_fields.py -v`
Expected: FAIL (`KeyError: 'brand'`).

- [ ] **Step 3: Add the two keys**

In `backend/app/main.py`, inside `_product_card`'s returned dict, immediately after the `"category": product.category,` line add:
```python
        "brand": product.brand,          # v3 slot 카탈로그(없으면 None)
        "ingredients": product.ingredients,  # 핵심성분(요약)
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_product_card_fields.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/main.py backend/tests/test_product_card_fields.py
git commit -m "feat(card): _product_card에 brand/ingredients 노출

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 6: 퀵 `/api/skin-report` 배선 (slot + effect_tags + SE-H)

**Files:**
- Modify: `backend/app/main.py` (`_routine_payload` 725–756, `_skin_report_payload` 759–769)
- Test: `backend/tests/test_skin_report_slots.py`

**Interfaces:**
- Consumes: `resolve_base_slots`, `resolve_addon_slots`, `compose_routine_slots`, `slot_label`, `slot_time`, `effect_tags_for_poles` (Task 3); `rank_slot_products` (Task 4); `_product_card` (Task 5).
- Produces: `_routine_payload` steps = `{slot_id, category, time_of_day, product_primary, product_alt, rest}`; `_skin_report_payload`에 `effect_tags: list[str]`.

- [ ] **Step 1: Write the failing test**

`backend/tests/test_skin_report_slots.py`:
```python
"""퀵 /skin-report: slot 기반 루틴 + SE-H(dehydration) + effect_tags, 별명/타입코드 누출 0."""
from __future__ import annotations

from tests.conftest import file_backed_db
from app.models.catalog import Product
from app.main import _routine_payload, _skin_report_payload
from app.services.baumann import score_baumann


def _seed_slots(s):
    rows = [
        ("CL-S", "T1", 87), ("TO-S", "T1", 82), ("MO-OS", "T1", 77), ("SU-S", "T1", 79),
        ("SE-H", "T1", 87),
    ]
    for slot, tier, sc in rows:
        s.add(Product(id=f"prod_skin_{slot.lower().replace('-', '_')}_{tier.lower()}",
                      name=f"{slot} 제품", axis="skin", category=slot, slot_id=slot,
                      tier=tier, score100=sc, source_url="https://x", brand="B", ingredients="i"))
    s.commit()


def _answers(q1, q2):
    # 12문항 퀵: q1=피부타입, q2=수부지, 나머지는 유효 보기로 채움(엔진 검증 통과용 최소값)
    base = {f"q{i}": "a" for i in range(1, 13)}
    base["q1"], base["q2"], base["q10"] = q1, q2, "none"
    return base


def test_osnt_dehydrated_gives_5_slot_cards_with_seh_after_toner():
    with file_backed_db() as (_ov, factory):
        s = factory(); _seed_slots(s)
        # 지성+민감 유도값 + 수부지 yes. (정확한 q매핑은 baumann.py _validate에 맞춘다)
        profile = score_baumann(_answers("oily", "yes"))
        routine = _routine_payload(s, profile)
        slots = [step["slot_id"] for step in routine["steps"]]
        assert slots[:2] == ["CL-S" if profile.baumann_type[1] == "S" else "CL-O", slots[1]]
        assert "SE-H" in slots and slots.index("SE-H") == 2   # 토너 다음
        payload = _skin_report_payload(s, profile)
        assert isinstance(payload["effect_tags"], list) and payload["effect_tags"]
        # 불변식: type_code/별명 미노출
        assert "type_code" not in payload and "nickname" not in payload
        s.close()


def test_not_dehydrated_no_seh():
    with file_backed_db() as (_ov, factory):
        s = factory(); _seed_slots(s)
        profile = score_baumann(_answers("oily", "no"))
        slots = [x["slot_id"] for x in _routine_payload(s, profile)["steps"]]
        assert "SE-H" not in slots
        s.close()
```
> 실행자 주의: `_answers`의 q1/q2 보기 코드는 `app/services/baumann.py::_validate` + `_OD_BY_Q1`/`_SEBUM_BY_Q1`의 실제 허용 코드에 맞춘다(예: `oily`/`dry`/`tzone_only`, `yes`/`no`/`unsure`). 테스트 작성 전 그 상수를 확인하고 값을 채울 것.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_skin_report_slots.py -v`
Expected: FAIL (steps에 `slot_id` 없음 / payload에 `effect_tags` 없음).

- [ ] **Step 3: Rewrite `_routine_payload` to slot-based**

In `backend/app/main.py`, replace the body of `_routine_payload` with:
```python
def _routine_payload(session: Session, profile: BaumannProfile) -> dict:
    """pole -> base 4슬롯(+SE-H) -> slot별 랭킹(T1/T2/rest). severe면 steps=[](§7).

    edu_note 노출 게이트 제거(§6): source_url 존재만으로 노출(랭커가 이미 보장).
    """
    if profile.safety_gate == "severe":
        return {"base": [], "addons": [], "steps": []}
    bt = profile.baumann_type
    poles = {"OD": bt[0], "SR": bt[1], "PN": bt[2], "WT": bt[3]}
    signals = {"dehydrated": profile.flags["dehydration"]}
    base = resolve_base_slots(poles)
    addon = resolve_addon_slots(poles, signals)
    ordered = compose_routine_slots(base, addon)
    steps: list[dict] = []
    for slot in ordered:
        ranked = rank_slot_products(session, slot)
        steps.append({
            "slot_id": slot,
            "category": slot_label(slot),
            "time_of_day": slot_time(slot),
            "product_primary": _product_card(ranked[0]) if ranked else None,
            "product_alt": _product_card(ranked[1]) if len(ranked) > 1 else None,
            "rest": [_product_card(p) for p in ranked[2:]],
        })
    return {"base": base, "addons": addon, "steps": steps}
```

- [ ] **Step 4: Add `effect_tags` to `_skin_report_payload`**

In `backend/app/main.py`, in `_skin_report_payload`, add an `effect_tags` key. Replace the return dict with:
```python
def _skin_report_payload(session: Session, profile: BaumannProfile) -> dict:
    bt = profile.baumann_type
    poles = {"OD": bt[0], "SR": bt[1], "PN": bt[2], "WT": bt[3]}
    return {
        "baumann_type": profile.baumann_type,
        "type_name": _baumann_type_name(profile),
        "axes": profile.axes,
        "flags": profile.flags,
        "safety_gate": profile.safety_gate,
        "concern_bands": _concern_bands(profile.concern_vector),
        "routine": _routine_payload(session, profile),
        "effect_tags": effect_tags_for_poles(poles),
        "confidence": profile.overall_confidence,
    }
```

- [ ] **Step 5: Add imports**

Ensure `backend/app/main.py` imports the new helpers (near the existing `from app.services.baumann_routine import ...` block):
```python
from app.services.slot_routine import (
    resolve_base_slots, resolve_addon_slots, compose_routine_slots,
    slot_label, slot_time, effect_tags_for_poles, derive_dehydrated_64,
)
from app.services.slot_product_rank import rank_slot_products
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_skin_report_slots.py -v`
Expected: PASS.

- [ ] **Step 7: Regression — quick report endpoint + concern still intact**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/ -k "baumann or skin_report or quest" -v`
Expected: PASS (기존 테스트가 `_routine_payload`의 옛 `product`/`category`/`edu_note` 키에 의존하면 그 테스트를 새 슬롯 shape로 업데이트 — 옛 category 조회 기대만 고쳐 쓰고, 다른 경로는 손대지 않는다).

- [ ] **Step 8: Commit**

```bash
git add backend/app/main.py backend/tests/test_skin_report_slots.py
git commit -m "feat(report): 퀵 /skin-report를 slot 라우팅+SE-H+effect_tags로 배선

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 7: 정밀 `/api/skin-report-full` 배선 (제품만 slot, 조언 유지)

**Files:**
- Modify: `backend/app/main.py` (`submit_skin_report_full`, 1207–1238)
- Modify: `backend/app/services/baumann_full_payload.py` (`build_full_report` 제품 조립부)
- Modify: `backend/tests/test_skin_report_full.py` (기존 `products_by_category` 시그니처 사용처를 slot로 갱신)
- Test: `backend/tests/test_skin_report_full_slots.py`

**Interfaces:**
- Changed: `build_full_report(instrument, result, products_by_slot: dict, routing=None, slot_order: list[str] | None = None)` — 제품은 `slot_order` 순서로 `products_by_slot[slot][0]` 채움. `care_directions`/`effect_tags`/`nickname`/`type_code`/`axes`는 현행 유지(routing=category 기반 care).

- [ ] **Step 1: Write the failing test**

`backend/tests/test_skin_report_full_slots.py`:
```python
"""정밀 /skin-report-full: 제품이 slot 소스, care_directions/별명/type_code는 유지."""
from __future__ import annotations

from app.services.baumann_engine import load_instrument, score
from app.services.baumann_full_payload import build_full_report


def _answers_all(opt="a", od10="a"):
    inst = load_instrument("baumann_male_64")
    out = []
    for q in inst["questions"]:
        oid = od10 if q["id"] == "OD_10" else opt
        # 해당 문항에 그 옵션이 없으면 첫 옵션으로 폴백
        valid = {o["id"] for o in q["options"]}
        out.append({"question_id": q["id"], "option_id": oid if oid in valid else next(iter(valid))})
    return inst, out


def test_products_come_from_slot_order_and_copy_preserved():
    inst, answers = _answers_all(opt="a", od10="b")   # 대부분 a(높은 점수=지성/민감/색소/주름)
    result = score(inst, answers)
    poles = result.poles
    products_by_slot = {"CL-S": [{"id": "x", "name": "클렌저", "source_url": "https://x"}]}
    slot_order = ["CL-S", "TO-S", "MO-OS", "SU-S"]
    payload = build_full_report(inst, result, products_by_slot, routing=None, slot_order=slot_order)
    assert payload["products"] and payload["products"][0]["id"] == "x"
    # 정밀은 별명/타입코드/조언 유지(D3)
    assert payload["type_code"] == result.type_code
    assert payload["nickname"]
    assert isinstance(payload["care_directions"], list)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_skin_report_full_slots.py -v`
Expected: FAIL (`build_full_report`가 `slot_order` 인자를 모름 / 제품을 category로 조립).

- [ ] **Step 3: Update `build_full_report` product assembly**

In `backend/app/services/baumann_full_payload.py`:
- Change the signature to:
```python
def build_full_report(instrument: dict, result: ScoreResult, products_by_slot: dict,
                      routing=None, slot_order=None) -> dict:
```
- Replace the product-assembly loop (currently `for cat in routine_categories(...)`) with:
```python
    products: list[dict] = []
    for slot in (slot_order or []):
        rows = products_by_slot.get(slot) or []
        if rows:
            products.append(rows[0])
```
- Keep everything else (effect_tags, care via `routing["addons"]`, nickname, type_code, axes) unchanged. `routing` still defaults via `resolve_routine(code, gate="none", flags={})` when None (care_directions 텍스트 유지, 퇴행 방지).

- [ ] **Step 4: Rewire the endpoint**

In `backend/app/main.py`, replace the product block inside `submit_skin_report_full` (the `resolve_routine(...)` + `products_by_category` loop, ~1221-1232) with:
```python
        answers = [a.model_dump() for a in body.answers]
        try:
            result = score(inst, answers)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail={"error": "invalid_answers", "msg": str(exc)})

        poles = result.poles
        signals = {"dehydrated": derive_dehydrated_64(poles, answers)}
        slot_order = compose_routine_slots(resolve_base_slots(poles), resolve_addon_slots(poles, signals))
        products_by_slot: dict[str, list] = {}
        for slot in slot_order:
            ranked = rank_slot_products(session, slot)
            if ranked:
                products_by_slot[slot] = [_product_card(ranked[0])]

        payload = build_full_report(inst, result, products_by_slot, slot_order=slot_order)
```
> Note: the existing `score(...)` call (line 1216) is folded into the block above — delete the old `result = score(...)` / `resolve_routine` / `products_by_category` lines so `score` runs once.

- [ ] **Step 5: Update the existing full-report test**

In `backend/tests/test_skin_report_full.py`, wherever `build_full_report(...)` is called with `products_by_category`, switch to the new kwargs (`products_by_slot={...}, slot_order=[...]`). Keep assertions on `effect_tags`/`nickname`/`type_code`/`care_directions` (those are unchanged).

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/test_skin_report_full_slots.py tests/test_skin_report_full.py tests/test_instrument_endpoint.py -v`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/app/main.py backend/app/services/baumann_full_payload.py backend/tests/test_skin_report_full_slots.py backend/tests/test_skin_report_full.py
git commit -m "feat(report): 정밀 /skin-report-full 제품을 slot 소스로(조언·별명·타입코드 유지)

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 8: 프론트 타입 (`api.ts`)

**Files:**
- Modify: `frontend/src/api.ts` (`ProductCard` 416–429, `RoutineStep` 255–260, `SkinReport` 262–271)

**Interfaces:**
- Produces: `ProductCard.brand?`, `ProductCard.ingredients?`; `RoutineStep` = `{slot_id, category, time_of_day, product_primary, product_alt, rest}`; `SkinReport.effect_tags: string[]`.

- [ ] **Step 1: Extend `ProductCard`**

In `frontend/src/api.ts` `ProductCard` interface (around line 416-429), add two optional fields:
```ts
  brand?: string | null;
  ingredients?: string | null;
```

- [ ] **Step 2: Replace `RoutineStep`**

Replace the `RoutineStep` interface (255-260) with:
```ts
export interface RoutineStep {
  slot_id: string;
  category: string;          // 표시 라벨: 클렌징/토너/보습/선크림/수분세럼
  time_of_day: "both" | "am" | "pm";
  product_primary: ProductCard | null;
  product_alt: ProductCard | null;
  rest: ProductCard[];
}
```

- [ ] **Step 3: Add `effect_tags` to `SkinReport`**

In the `SkinReport` interface (262-271), add after `concern_bands`:
```ts
  effect_tags: string[];
```

- [ ] **Step 4: Typecheck**

Run: `cd frontend && npm run build`
Expected: FAIL — `SkinReport.tsx` still reads `s.category`/`s.product`/`s.time`/`s.edu_note` (fixed in Task 10). This confirms the type change took effect. (If any OTHER file breaks, note it; only `SkinReport.tsx` should.)

- [ ] **Step 5: Commit**

```bash
git add frontend/src/api.ts
git commit -m "feat(api): RoutineStep(slot primary/alt/rest)+ProductCard brand/ingredients+effect_tags

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 9: `ProductPicks` brand/ingredients 렌더

**Files:**
- Modify: `frontend/src/screens/ProductPicks.tsx` (`PickRow`, 28-48)

**Interfaces:**
- Consumes: `ProductCard.brand?`, `ProductCard.ingredients?` (Task 8). 필드 없으면 현행과 동일(타 화면 무영향).

- [ ] **Step 1: Render brand under the name, ingredients under vendor**

In `frontend/src/screens/ProductPicks.tsx` `PickRow`, add a brand line under the name row and an ingredients line. Replace the vendor line block (line 42) region with:
```tsx
          {p.brand && <div style={{ fontSize: 12, color: "var(--nl-text-secondary)", marginTop: 2 }}>{p.brand}</div>}
          {p.vendor && <div style={{ fontSize: 11, color: "var(--nl-text-muted)", marginTop: 2 }}>{p.vendor}</div>}
          {!compact && p.ingredients && (
            <div style={{ fontSize: 11, color: "var(--nl-text-muted)", marginTop: 4 }}>
              핵심성분 · {p.ingredients}
            </div>
          )}
```

- [ ] **Step 2: Typecheck**

Run: `cd frontend && npm run build`
Expected: same as Task 8 Step 4 (only `SkinReport.tsx` errors remain). No new errors from `ProductPicks.tsx`.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/screens/ProductPicks.tsx
git commit -m "feat(picks): 카드에 brand/핵심성분 노출(옵셔널, 타 화면 무영향)

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 10: `/report` 화면 — 리치 카드 + effect_tags + progressive disclosure

**Files:**
- Modify: `frontend/src/screens/SkinReport.tsx` (routine 렌더 블록 98-125, effect_tags 추가)

**Interfaces:**
- Consumes: `report.routine.steps[]` (slot shape), `report.effect_tags` (Task 8); `ProductPicks` (Task 9).

- [ ] **Step 1: Import ProductPicks**

At top of `frontend/src/screens/SkinReport.tsx`, add:
```tsx
import ProductPicks from "./ProductPicks";
```

- [ ] **Step 2: Add effect_tags chips + replace routine block**

Replace the routine block (currently `추천 루틴` heading + `report.routine.steps.map(...)`, lines 98-125) with the effect-tag chips, a core-vs-expand split, and `ProductPicks` per step:
```tsx
            {/* 효과 태그 칩 (노출용, pole 기반) */}
            {report.effect_tags.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 20 }}>
                {report.effect_tags.map((t) => (
                  <span key={t} style={{
                    fontSize: 12, padding: "5px 11px", borderRadius: 99,
                    background: "var(--nl-surface-2)", color: "var(--nl-text-secondary)",
                  }}>{t}</span>
                ))}
              </div>
            )}

            {/* 추천 루틴 — 코어(클렌징·보습·선크림) + '전체 루틴 보기'로 토너/수분세럼 확장(§6) */}
            <p style={{ fontSize: 18, fontWeight: 600, color: "var(--nl-text-primary)", marginTop: 24 }}>
              추천 루틴
            </p>
            {(() => {
              const isExtra = (c: string) => c === "토너" || c === "수분세럼";
              const core = report.routine.steps.filter((s) => !isExtra(s.category));
              const extra = report.routine.steps.filter((s) => isExtra(s.category));
              const timeLabel = (t: string) => (t === "am" ? "아침" : t === "pm" ? "저녁" : "아침·저녁");
              const stepProducts = (s: (typeof report.routine.steps)[number]) =>
                [s.product_primary, s.product_alt, ...s.rest].filter(Boolean) as NonNullable<
                  (typeof report.routine.steps)[number]["product_primary"]
                >[];
              const renderStep = (s: (typeof report.routine.steps)[number]) => {
                const prods = stepProducts(s);
                return prods.length > 0 ? (
                  <ProductPicks
                    key={s.slot_id}
                    title={`${s.category} · ${timeLabel(s.time_of_day)}`}
                    axis="skin"
                    products={prods}
                    collapsible
                  />
                ) : (
                  <div key={s.slot_id} style={{
                    marginTop: 12, padding: "var(--nl-card-pad)", borderRadius: "var(--nl-card-radius)",
                    background: "var(--nl-surface)", boxShadow: "var(--nl-shadow-card)",
                  }}>
                    <div style={{ fontSize: 11, color: "var(--nl-text-muted)" }}>{timeLabel(s.time_of_day)}</div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 2 }}>{s.category} · 준비 중</div>
                  </div>
                );
              };
              return (
                <>
                  {core.map(renderStep)}
                  {extra.length > 0 && (
                    <details style={{ marginTop: 12 }}>
                      <summary style={{ fontSize: 13, color: "var(--nl-accent)", cursor: "pointer" }}>
                        전체 루틴 보기 ({extra.length})
                      </summary>
                      {extra.map(renderStep)}
                    </details>
                  )}
                </>
              );
            })()}
```

- [ ] **Step 3: Typecheck / build**

Run: `cd frontend && npm run build`
Expected: PASS (no type errors — `SkinReport.tsx` now consumes the slot shape).

- [ ] **Step 4: Commit**

```bash
git add frontend/src/screens/SkinReport.tsx
git commit -m "feat(report): /report 리치 제품카드+효과태그+토너/SE-H progressive disclosure

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 11: 전체 회귀 + 수동 검증 + 배포 노트

**Files:**
- None (verification only). 필요 시 검증 노트를 `docs/superpowers/plans/`에 남긴다.

- [ ] **Step 1: Backend full suite**

Run: `cd backend && .venv/Scripts/python.exe -m pytest tests/ -q`
Expected: ALL PASS. scan 경로(`test_scan_*`, `test_product_rank`, `test_quest_routing`)·64/12 채점·마이그레이션 전부 green. 실패 시 그 테스트가 옛 category shape에 의존하는지 확인하고, **설문 경로 테스트만** 새 슬롯 shape로 갱신(scan/엔진 테스트는 손대지 않는다).

- [ ] **Step 2: Frontend build**

Run: `cd frontend && npm run build`
Expected: PASS (타입·번들 에러 0).

- [ ] **Step 3: Local end-to-end 수동 검증 (verify 스킬 권장)**

백엔드 기동(`cd backend && .venv/Scripts/python.exe -m uvicorn app.main:app`) + 프론트 dev(`cd frontend && npm run dev`), DB에 `seed_catalog_v3` 적용 후:
- [ ] 퀵 OSNT 완주 → CL-S·TO-S·MO-OS·SU-S 카드 + 링크 정상 (수부지=yes면 SE-H 5번째, 토너 다음)
- [ ] 퀵 ORPW → CL-O·TO-O·MO-O·SU-O (SE-P/SE-WR 미노출 = defer 정상)
- [ ] 퀵 DRNT → …MO-D / DSPW → …MO-DS
- [ ] `/report`에 별명·점수·"진단" 문구 없음, 효과태그 칩 노출, '전체 루틴 보기'로 토너/SE-H 확장
- [ ] 정밀 64문항: 제품이 slot 소스, 별명·type_code·care_directions 유지; 수부지(OD=O & OD_10=b) 유저만 SE-H
- [ ] SE-H T3 링크 클릭 → 쿠팡 정상 랜딩(https 접두 확인), `user_product_actions(link_clicked)` 적재
- [ ] scan(셀피) 경로 기존 동작 회귀 없음

- [ ] **Step 4: 배포 순서 노트(실행 아님, 머지 전 체크)**

prod 반영 시 반드시 순서: ① Supabase에 `0016` 먼저(`alembic upgrade head`) → ② `seed_catalog_v3` 실행 → ③ 백엔드/프론트 배포·머지. 역순 시 slot 컬럼 부재로 500 (deployment-prod 메모리).

- [ ] **Step 5: 최종 커밋(있으면) + PR 준비**

검증 노트/미세 수정이 있으면 커밋. `feat/catalog-v3-survey-sync` → main PR 초안(§9 MO-DS 총점 공백 이슈를 PR 본문에 mj 보고 항목으로 명시).

---

## Self-Review (작성자 체크 완료)

**Spec coverage:** §2 마이그→T1, §3 시드→T2, §4 리졸버/SE-H→T3, §5 랭커→T4, §6.1 퀵배선/effect_tags→T5·T6, §6.2 정밀배선/조언유지→T7, §7 프론트→T8·T9·T10, §8 테스트→각 태스크+T11, §10 배포→T11, §9 MO-DS 데이터이슈→T4(결정론 정렬)+T11(PR 보고). 갭 없음.

**Placeholder scan:** 모든 코드 스텝에 실제 코드/명령 포함. 유일한 조사-후-작성 지점(T6 `_answers` q코드)은 근거 파일(`baumann.py::_validate`) 명시로 대체 — 실행자가 확인할 정확한 위치 지정.

**Type consistency:** `resolve_base_slots`/`resolve_addon_slots`/`compose_routine_slots`/`slot_label`/`slot_time`/`effect_tags_for_poles`/`derive_dehydrated_64`(T3) ↔ 사용처(T6·T7) 시그니처 일치. `rank_slot_products`(T4) ↔ T6·T7 일치. RoutineStep 필드(`slot_id/category/time_of_day/product_primary/product_alt/rest`)가 백엔드(T6)·타입(T8)·화면(T10) 3곳 동일. `build_full_report(products_by_slot, slot_order=)`(T7) 일관.
