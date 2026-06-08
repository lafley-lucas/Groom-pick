# 추천 제품 대안(T2/T3) 노출 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 엑셀 카테고리 시트의 T2/T3 후보 제품(전동 눈썹 정리기 등)을 카탈로그에 적재하고, `/picks` 모아보기의 "다른 추천템 보기"에 눈썹 후보까지 합류시켜 검증된 다른 제품을 펼쳐 볼 수 있게 한다.

**Architecture:** 피부 대안 경로(백엔드 `_resolve_skin_products` primary/alt/rest + 프론트 `skinCandidates` 토글)는 이미 완성돼 있고 데이터만 비어 있다. 따라서 (1) `seed_catalog.py`에 카테고리 시트 로더를 추가해 모든 티어를 적재하고, (2) 눈썹을 같은 tier 경로로 일반화(`_resolve_tiered_products`)해 `eyebrow_alternatives`를 응답에 싣고, (3) 프론트 "다른 추천템" 섹션에 눈썹 후보를 추가한다. 결과 화면은 무변경.

**Tech Stack:** Python 3.11 / FastAPI / SQLAlchemy / Alembic / openpyxl(시드 전용) · React + TypeScript + Vitest.

**Spec:** `docs/superpowers/specs/2026-06-08-groompick-product-alternatives-design.md`

---

## File Structure

- `backend/app/seed_catalog.py` — **확장**: `CATEGORY_SHEETS` 매핑 + `_tier`/`_rating`/`_header_index` 헬퍼 + `load_category_sheets()`. `__main__`을 전체 시딩 순서로 교체.
- `backend/app/seed.py` — **수정**: `seed(session, *, include_products=True)` 파라미터 추가(기본 동작 불변).
- `backend/app/main.py` — **수정**: `_resolve_skin_products` → `_resolve_tiered_products(axis, category)` 일반화, 피부 호출부 갱신, `eyebrow_alternatives` payload 추가.
- `backend/tests/test_catalog_loader.py` — **확장**: 카테고리 시트 합성 워크북 적재 테스트.
- `backend/tests/test_seed_products_flag.py` — **신규**: `include_products=False` 테스트.
- `backend/tests/test_eyebrow_alternatives.py` — **신규**: 눈썹 tier 해석 + payload 테스트.
- `frontend/src/api.ts` — **수정**: `ScanResponse.eyebrow_alternatives?` 추가.
- `frontend/src/screens/RecommendSummary.tsx` — **수정**: "다른 추천템"에 눈썹 후보 합류.
- `frontend/src/screens/RecommendSummary.test.tsx` — **확장**: 눈썹 후보 펼침 테스트.

---

## Task 0: 마이그레이션 적용 (dev DB 스키마 정렬)

**Files:**
- Modify: (없음 — 운영 단계) `backend/data/newlook.db`

- [ ] **Step 1: 현재 alembic 리비전 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m alembic current`
Expected: `0006_axis_notify` (또는 head보다 낮은 리비전)

- [ ] **Step 2: head로 업그레이드**

Run: `cd backend && ./.venv/Scripts/python.exe -m alembic upgrade head`
Expected: 0007~0012 적용 로그, 에러 없음

- [ ] **Step 3: 신규 컬럼 존재 확인**

Run:
```bash
cd backend && ./.venv/Scripts/python.exe -c "import sqlite3; c=sqlite3.connect('data/newlook.db'); print([r[1] for r in c.execute('PRAGMA table_info(products)')])"
```
Expected: 목록에 `axis`, `tier`, `price_krw`, `vendor`, `review_signal`, `score100` 포함

> 코드 변경 없음 → 커밋 없음. 마이그레이션은 이미 0010에 존재하므로 신규 마이그레이션 작성 금지.

---

## Task 1: `seed()`에 `include_products` 파라미터 추가

**Files:**
- Modify: `backend/app/seed.py:235-262`
- Test: `backend/tests/test_seed_products_flag.py` (Create)

- [ ] **Step 1: 실패 테스트 작성**

Create `backend/tests/test_seed_products_flag.py`:
```python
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
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_seed_products_flag.py -v`
Expected: FAIL — `seed()` got an unexpected keyword argument 'include_products'

- [ ] **Step 3: `seed.py` 구현**

`backend/app/seed.py`의 `def seed(session: Session | None = None) -> dict[str, int]:` 함수를 아래로 교체:
```python
def seed(session: Session | None = None, *, include_products: bool = True) -> dict[str, int]:
    """Load all reference data. Returns counts for reporting. Idempotent.

    include_products=False면 제품 카탈로그(하드코딩 7개)를 건너뛴다 — 프로덕션은 엑셀 로더
    (seed_catalog.load_category_sheets)를 단일 출처로 쓰므로 중복 적재를 피한다. 기본값 True는
    기존 테스트/동작 보존(자체 완결 참조 데이터셋).
    """
    own = session is None
    s = session or SessionLocal()
    try:
        sector_by_code = {d["code"]: _upsert_sector(s, d) for d in SECTORS}
        s.flush()

        face_id = sector_by_code["face"].id
        axis_by_code = {d["code"]: _upsert_axis(s, d, face_id) for d in AXES}
        s.flush()

        for g in GUIDES:
            _upsert_guide(s, g, axis_by_code[g["axis_code"]].id)

        if include_products:
            for p in PRODUCTS:
                _upsert_product(s, p)

        s.commit()
        return {
            "sectors": len(SECTORS),
            "axes": len(AXES),
            "guides": len(GUIDES),
            "products": len(PRODUCTS) if include_products else 0,
        }
    finally:
        if own:
            s.close()
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_seed_products_flag.py tests/test_models.py -v`
Expected: PASS (신규 2 + 기존 test_models 모두 통과 — `products: 7` 단언 유지)

- [ ] **Step 5: 커밋**

```bash
git add backend/app/seed.py backend/tests/test_seed_products_flag.py
git commit -m "feat(seed): include_products 플래그 — 프로덕션 단일 카탈로그 출처 분리"
```

---

## Task 2: 카테고리 시트 로더 `load_category_sheets`

**Files:**
- Modify: `backend/app/seed_catalog.py` (헬퍼 + 로더 추가, `__main__` 교체)
- Test: `backend/tests/test_catalog_loader.py` (확장)

- [ ] **Step 1: 실패 테스트 작성**

`backend/tests/test_catalog_loader.py` 끝에 추가:
```python
from app.seed_catalog import _tier, _rating, load_category_sheets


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
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_catalog_loader.py -v`
Expected: FAIL — cannot import `_tier`/`_rating`/`load_category_sheets`

- [ ] **Step 3: `seed_catalog.py` 구현**

`backend/app/seed_catalog.py`의 상단 import 아래(`SHEET = "확정카탈로그"` 다음)에 추가:
```python
# 카테고리 시트 → (axis, 카탈로그 카테고리 코드). 카테고리 코드는 recommendation_rules.json /
# main.py::_SKIN_STEP_TO_CATALOG_CATEGORY 와 일치해야 한다(시트의 한글/번호가 아니라 이 코드를 저장).
CATEGORY_SHEETS: dict[str, tuple[str, str]] = {
    "눈썹": ("eyebrow", "trimmer"),
    "피부①클렌징": ("skin", "gentle_cleanser"),
    "피부②진정": ("skin", "soothing"),
    "피부③스팟BHA": ("skin", "spot_bha"),
    "피부④보습올인원": ("skin", "moisturizer"),
    "피부⑤선스틱": ("skin", "sunscreen"),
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
```

같은 파일 끝(`if __name__` 위)에 로더 추가:
```python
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
    필수 3필드(name) 없으면 graceful skip — 절대 raise 안 함.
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

        def cell(row: list, j: int | None):
            return row[j] if (j is not None and j < len(row)) else None

        for row in rows[hidx + 1 :]:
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
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_catalog_loader.py -v`
Expected: PASS (기존 + 신규 모두)

- [ ] **Step 5: `__main__` 전체 시딩 순서로 교체**

`backend/app/seed_catalog.py` 맨 아래 `if __name__ == "__main__":` 블록을 교체:
```python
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
```

- [ ] **Step 6: 커밋**

```bash
git add backend/app/seed_catalog.py backend/tests/test_catalog_loader.py
git commit -m "feat(catalog): 카테고리 시트 T2/T3 로더 (전동 정리기 등 적재)"
```

---

## Task 3: 백엔드 — `_resolve_tiered_products` 일반화 + `eyebrow_alternatives`

**Files:**
- Modify: `backend/app/main.py:490-545` (resolver 일반화 + 피부 호출부), `main.py:1156-1168` (눈썹 payload)
- Test: `backend/tests/test_eyebrow_alternatives.py` (Create)

- [ ] **Step 1: 실패 테스트 작성**

Create `backend/tests/test_eyebrow_alternatives.py`:
```python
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
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_eyebrow_alternatives.py -v`
Expected: FAIL — cannot import `_resolve_tiered_products`

- [ ] **Step 3: `main.py`에 `_resolve_tiered_products` 추가 + `_resolve_skin_products`를 wrapper로**

> `tests/test_skin_catalog_resolution.py`가 `_resolve_skin_products(session, category)`의 별칭
> 변환(cleansing→gentle_cleanser)에 직접 의존하므로 **개명하지 않는다**. 일반 코어를 새로 추가하고,
> 기존 함수는 별칭만 입혀 위임하는 얇은 wrapper로 바꾼다 → 그 테스트와 `_skin_step_payload` 호출부
> 모두 무변경 통과.

`backend/app/main.py`의 `def _resolve_skin_products(session, category):` 함수 정의 **바로 위**에
일반화 코어를 추가:
```python
def _resolve_tiered_products(session: Session, axis: str, category: str):
    """카탈로그에서 (axis, category) 제품을 tier 순으로 → (primary, alt, rest) 카드.

    노출 슬롯은 edu_note 필수(핸드오프 §2.1 — '왜 골랐나'가 신뢰의 근거). T1→primary, T2→alt,
    나머지→더보기. 정렬 입력은 tier→score100→name 뿐(#5: ad/sponsor 컬럼 없음). 피부·눈썹 공용.
    """
    rows = list(
        session.scalars(
            select(Product).where(Product.axis == axis, Product.category == category)
        )
    )
    shown = [p for p in rows if (p.edu_note or "").strip()]
    shown.sort(key=lambda p: (_TIER_ORDER.get(p.tier or "T3", 3), -(p.score100 or 0), p.name))
    primary = _product_card(shown[0]) if len(shown) >= 1 else None
    alt = _product_card(shown[1]) if len(shown) >= 2 else None
    rest = [_product_card(p) for p in shown[2:]]
    return primary, alt, rest
```

이어서 기존 `_resolve_skin_products` **본문**을 아래로 교체(시그니처는 그대로 유지):
```python
def _resolve_skin_products(session: Session, category: str):
    """피부 단계 카테고리(cleansing 등)를 카탈로그 어휘(gentle_cleanser 등)로 별칭 변환 후
    tier 해석에 위임. BUG1 별칭은 여기 한 곳에 유지된다(_skin_step_payload·테스트가 의존)."""
    catalog_category = _SKIN_STEP_TO_CATALOG_CATEGORY.get(category, category)
    return _resolve_tiered_products(session, "skin", catalog_category)
```

- [ ] **Step 4: 회귀 확인 (피부 호출부·별칭 테스트 무변경)**

`_skin_step_payload`는 그대로 `_resolve_skin_products(session, s.category)`를 호출한다 — 변경 없음.

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_eyebrow_alternatives.py tests/test_skin_catalog_resolution.py tests/test_scan_endpoint.py tests/test_scan_branch.py -v`
Expected: PASS (신규 + 별칭/가격 회귀 + 스캔 동작 회귀)

- [ ] **Step 6: 눈썹 payload에 `eyebrow_alternatives` 추가**

`backend/app/main.py`의 `payload["eyebrow_products"] = [_product_card(p) for p in eb_products]` 다음 줄에 추가:
```python
            # 눈썹 대안(T2/T3) — 피부 rest와 대칭. /picks '다른 추천템'에서만 노출(결과화면 무변경).
            # 룰상 눈썹 카테고리는 항상 trimmer. 기본(eyebrow_products)에 든 id는 제외해 중복 카드 방지.
            shown_ids = {c["id"] for c in payload["eyebrow_products"]}
            _eb_primary, _eb_alt, _eb_rest = _resolve_tiered_products(session, "eyebrow", "trimmer")
            payload["eyebrow_alternatives"] = [
                c for c in [_eb_primary, _eb_alt, *_eb_rest]
                if c and c["id"] not in shown_ids
            ]
```

- [ ] **Step 7: 전체 백엔드 스위트 통과 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest -q`
Expected: PASS (전부; 246 + 신규)

- [ ] **Step 8: 커밋**

```bash
git add backend/app/main.py backend/tests/test_eyebrow_alternatives.py
git commit -m "feat(scan): eyebrow_alternatives — 눈썹 tier 대안을 응답에 동봉(피부와 대칭)"
```

---

## Task 4: 프론트 — 타입 + `/picks` 눈썹 후보 합류

**Files:**
- Modify: `frontend/src/api.ts:99-100` (타입), `frontend/src/screens/RecommendSummary.tsx`
- Test: `frontend/src/screens/RecommendSummary.test.tsx` (확장)

- [ ] **Step 1: 실패 테스트 작성**

`frontend/src/screens/RecommendSummary.test.tsx`의 `describe` 블록 안, 마지막 `it(...)` 뒤에 추가:
```tsx
  it("includes eyebrow alternatives in '다른 추천템 보기'", () => {
    const withEyebrowAlts = scan({
      eyebrow_products: [prod("e1", "와이드눈썹칼", "trimmer")],
      eyebrow_alternatives: [
        prod("e2", "전동 눈썹 정리기", "trimmer"),
        prod("e3", "눈썹 가위", "trimmer"),
      ],
    });
    renderAt({ scan: withEyebrowAlts });

    expect(screen.getByText("와이드눈썹칼")).toBeTruthy(); // 기본 픽
    expect(screen.queryByText("전동 눈썹 정리기")).toBeNull(); // 펼치기 전 숨김

    fireEvent.click(screen.getByText("다른 추천템 보기"));
    expect(screen.getByText("전동 눈썹 정리기")).toBeTruthy();
    expect(screen.getByText("눈썹 가위")).toBeTruthy();
  });

  it("shows the toggle when only eyebrow has candidates (no skin extras)", () => {
    const eyebrowOnly = scan({
      skin: { band: "관리 필요", observations: "", medical_routing: false, steps: [] },
      eyebrow_alternatives: [prod("e2", "전동 눈썹 정리기", "trimmer")],
    });
    renderAt({ scan: eyebrowOnly });
    expect(screen.getByText("다른 추천템 보기")).toBeTruthy();
  });
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/screens/RecommendSummary.test.tsx`
Expected: FAIL — "다른 추천템 보기" 미표시(눈썹 후보 미합류) / `eyebrow_alternatives` 타입 없음

- [ ] **Step 3: `api.ts` 타입 추가**

`frontend/src/api.ts`의 `eyebrow_products?: ProductCard[];` (line 100) 다음 줄에 추가:
```typescript
  // 눈썹 대안(T2/T3) — /picks '다른 추천템'에서만 노출. 비-face/구 응답이면 부재(optional).
  eyebrow_alternatives?: ProductCard[];
```

- [ ] **Step 4: `RecommendSummary.tsx` 눈썹 후보 합류**

`CATEGORY_NAME` 맵에 눈썹 항목 추가:
```typescript
const CATEGORY_NAME: Record<string, string> = {
  cleansing: "클렌징",
  soothing: "진정",
  spot_bha: "스팟 케어",
  moisture: "보습",
  suncream: "선크림",
  trimmer: "눈썹",
};
```

컴포넌트 본문에서 `const candidates = skinCandidates(scan);` 다음에 눈썹 후보를 합친다:
```typescript
  const eyebrowExtras = (scan.eyebrow_alternatives ?? []).slice(0, 2);
  const allCandidates = eyebrowExtras.length
    ? [...candidates, { category: "trimmer", products: eyebrowExtras }]
    : candidates;
```

그리고 기존 후보 렌더 블록에서 `candidates`를 `allCandidates`로 교체(토글 조건과 map 두 곳):
```tsx
      {allCandidates.length > 0 && (
        <>
          <LinkButton onClick={() => setShowMore((v) => !v)}>
            {showMore ? "다른 추천템 닫기" : "다른 추천템 보기"}
          </LinkButton>
          {showMore && (
            <div style={{ marginTop: 4 }}>
              {allCandidates.map((c) => (
                <ProductPicks
                  key={c.category}
                  title={`${CATEGORY_NAME[c.category] ?? c.category} · 다른 후보`}
                  axis={c.category === "trimmer" ? "eyebrow" : "skin"}
                  products={c.products}
                  scanId={scan.scan_id}
                />
              ))}
            </div>
          )}
        </>
      )}
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `cd frontend && npx vitest run src/screens/RecommendSummary.test.tsx`
Expected: PASS (기존 6 + 신규 2)

- [ ] **Step 6: 프론트 전체 스위트 + 타입체크**

Run: `cd frontend && npx vitest run && npx tsc --noEmit`
Expected: 테스트 PASS, 타입 에러 0

- [ ] **Step 7: 커밋**

```bash
git add frontend/src/api.ts frontend/src/screens/RecommendSummary.tsx frontend/src/screens/RecommendSummary.test.tsx
git commit -m "feat(picks): '다른 추천템 보기'에 눈썹 대안(전동 정리기 등) 합류"
```

---

## Task 5: dev DB 적재 + 수동 검증

**Files:** (없음 — 검증 단계)

- [ ] **Step 1: dev DB에 전체 카탈로그 적재**

Run: `cd backend && ./.venv/Scripts/python.exe -m app.seed_catalog`
Expected: `seeded reference: {...products: 0}` + `catalog loaded: {created: N, updated: 0}` (N>=20)

- [ ] **Step 2: 눈썹 제품 적재 확인**

Run:
```bash
cd backend && ./.venv/Scripts/python.exe -c "import sqlite3; c=sqlite3.connect('data/newlook.db'); [print(r) for r in c.execute(\"select tier,name from products where axis='eyebrow' order by tier\")]"
```
Expected: T1 와이드눈썹칼 + T2/T3 여러 개(전동 눈썹 정리기 포함)

- [ ] **Step 3: 앱 띄워 /picks에서 육안 확인**

`run` 스킬 또는 프로젝트 기동 방식으로 백엔드+프론트 실행 → 스캔 → 결과 → "이대로 진행하기" → `/picks`에서 **"다른 추천템 보기"** 클릭 → 눈썹/피부 후보(전동 정리기 등)가 펼쳐지는지 확인.
Expected: 눈썹 `눈썹 · 다른 후보` 섹션에 전동 정리기 노출, 피부 카테고리별 후보 노출.

> 검증 단계 — 코드 변경 없으면 커밋 없음.

---

## Self-Review (작성자 체크 결과)

- **Spec 커버리지**: §3.1(seed 단일출처)=Task1+Task2.5, §3.2(카테고리 로더)=Task2, §3.3(눈썹 백엔드)=Task3, §3.4(프론트 눈썹)=Task4, §3.5(타입)=Task4.3, 마이그레이션=Task0, 검증=Task5. 누락 없음.
- **Placeholder**: 모든 코드 단계에 실제 코드 포함. TODO/TBD 없음.
- **타입/이름 일관성**: `_resolve_tiered_products(session, axis, category)`가 Task3에서 정의되고 피부 호출부·눈썹 payload·테스트에서 동일 시그니처로 사용. `eyebrow_alternatives`가 백엔드 payload(Task3.6)·api.ts 타입(Task4.3)·프론트 사용(Task4.4)·테스트에서 일치. `load_category_sheets`/`_tier`/`_rating`/`_score100` 정의(Task2.3)와 테스트(Task2.1) import 일치.
- **회귀 안전**: `seed()` 기본값 True로 기존 테스트 무변경. 결과 화면(AxisResults/SkinPlanView) 무수정. `_resolve_skin_products`는 **개명하지 않고** 별칭 wrapper로 유지 → `test_skin_catalog_resolution.py`와 `_skin_step_payload` 호출부 모두 무변경(Task3.3). 일반 코어는 신규 `_resolve_tiered_products`.
