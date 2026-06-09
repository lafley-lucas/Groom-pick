# 피부 루틴 재설계(아침/저녁 + 토너) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 피부 루틴을 클렌징→토너→보습→선크림(아침)→스팟(저녁) 순으로 재구성하고, 각 단계에 아침/저녁 칩을 달며, 토너 단계를 신규 추가한다(진정 제외).

**Architecture:** `map_skin_steps`(STUB)의 SKIN_CATEGORIES를 새 순서로 바꾸고 `SkinStep.time_of_day`를 추가한다. main.py가 그 필드를 직렬화하고, 프론트 SkinPlanView가 단계별 칩을 렌더한다. 토너 제품은 엑셀 `피부⑥토너` 시트(신규)에서 로더가 읽으며, 비어 있으면 "추천 준비중".

**Tech Stack:** Python 3.11 / FastAPI / SQLAlchemy / openpyxl(시드 전용) · React + TS + Vitest.

**Spec:** `docs/superpowers/specs/2026-06-09-groompick-skin-routine-am-pm-design.md`
**Branch:** feat/product-alternatives (이어서). Windows: pytest는 `cd backend && ./.venv/Scripts/python.exe -m pytest`, 프론트는 `cd frontend && npx ...`. git add는 의도한 파일만(`docs/~$*.xlsx` 잠금파일 절대 스테이징 금지).

---

## File Structure
- `backend/app/services/skin_step_mapping.py` — SKIN_CATEGORIES 새 순서, SKIN_STEP_TIME/TIME_OF_DAY 상수, SkinStep.time_of_day, map_skin_steps 재작성.
- `backend/app/main.py` — `_skin_step_payload`에 time_of_day 직렬화.
- `backend/app/seed_catalog.py` — CATEGORY_SHEETS에 `피부⑥토너→(skin,toner)`.
- `backend/tests/test_skin_bfull.py` — soothing→toner, time_of_day 테스트.
- `frontend/src/api.ts` — SkinStep.time_of_day.
- `frontend/src/screens/SkinPlanView.tsx` — STEP_META(토너+/진정−), ORDERED_CATS, 시간대 칩.
- `frontend/src/screens/SkinPlanView.test.tsx` — fixture·칩 테스트.
- `docs/newlook_product_scoring.xlsx` — `피부⑥토너` 시트 신규(빈 채로).

---

## Task 1: 백엔드 — map_skin_steps 재설계 (SKIN_CATEGORIES + time_of_day)

**Files:**
- Modify: `backend/app/services/skin_step_mapping.py`
- Test: `backend/tests/test_skin_bfull.py`

- [ ] **Step 1: 기존 테스트를 새 계약으로 갱신 + 신규 테스트(실패 유도)**

`backend/tests/test_skin_bfull.py`에서 아래 두 테스트의 본문을 교체:
```python
def test_trouble_none_skips_spot_bha_and_renumbers():
    plan = map_skin_steps(50, "none")
    cats = [s.category for s in plan.steps]
    assert "spot_bha" not in cats  # none -> spot 단계 제외
    assert cats == ["cleansing", "toner", "moisture", "suncream"]
    assert [s.order for s in plan.steps] == [1, 2, 3, 4]
    assert plan.medical_routing is False


def test_owned_categories_render_as_owned_state():
    plan = map_skin_steps(50, "mild", owned_categories=["cleansing", "moisture"])
    state = {s.category: s.state for s in plan.steps}
    assert state["cleansing"] == "owned"
    assert state["moisture"] == "owned"
    assert state["toner"] == "recommend"
```

그리고 파일 끝(마지막 map_skin_steps 테스트 뒤, `# --- /api/skin-routine` 위)에 추가:
```python
def test_step_order_is_cleansing_toner_moisture_suncream_spot():
    plan = map_skin_steps(50, "mild")
    assert [s.category for s in plan.steps] == ["cleansing", "toner", "moisture", "suncream", "spot_bha"]


def test_time_of_day_chips():
    plan = map_skin_steps(50, "mild")
    tod = {s.category: s.time_of_day for s in plan.steps}
    assert tod["cleansing"] == "both"
    assert tod["toner"] == "both"
    assert tod["moisture"] == "both"
    assert tod["suncream"] == "am"
    assert tod["spot_bha"] == "pm"


def test_soothing_is_not_in_routine():
    assert "soothing" not in [s.category for s in map_skin_steps(50, "mild").steps]
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_skin_bfull.py -v`
Expected: FAIL — 새 순서/토너/time_of_day 미구현.

- [ ] **Step 3: skin_step_mapping.py 구현**

`SKIN_CATEGORIES` 정의를 교체하고 시간대 상수를 추가(파일 상단 상수 영역):
```python
# 단일 목록 순서(아침/저녁 칩으로 시점 구분). 클렌징→토너→보습→선크림(아침)→스팟(저녁).
SKIN_CATEGORIES: tuple[str, ...] = (
    "cleansing",  # 클렌징
    "toner",      # 토너 (신규)
    "moisture",   # 보습
    "suncream",   # 선크림 (아침)
    "spot_bha",   # 스팟(BHA) — 저녁, trouble_level로 skip/recommend/medical
)

# 단계별 시간대(아침/저녁 칩). both=아침·저녁, am=아침만, pm=저녁만.
SKIN_STEP_TIME: dict[str, str] = {
    "cleansing": "both",
    "toner": "both",
    "moisture": "both",
    "suncream": "am",
    "spot_bha": "pm",
}
TIME_OF_DAY: tuple[str, ...] = ("both", "am", "pm")
```
> 기존 SKIN_CATEGORIES 정의(cleansing/soothing/spot_bha/moisture/suncream)는 통째로 위 값으로 대체. SKIN_STATES/TROUBLE_LEVELS/SKIN_BANDS는 그대로.

`SkinStep` 데이터클래스에 time_of_day 필드 추가(state 다음, 기본값 있는 필드들 앞):
```python
@dataclass
class SkinStep:
    category: str                       # SKIN_CATEGORIES 중 하나
    order: int                          # 1..N (표시 순서; skip 시 순차 재번호)
    state: str                          # 'recommend' | 'owned' | 'medical'
    time_of_day: str = "both"           # 'both' | 'am' | 'pm' (아침/저녁 칩)
    product_primary_id: str | None = None
    product_alt_id: str | None = None
    rest_ids: list[str] = field(default_factory=list)
```

`map_skin_steps` 본문을 교체:
```python
def map_skin_steps(
    skin_score: int,
    trouble_level: str,
    owned_categories: list[str] | None = None,
) -> SkinPlan:
    """피부 점수(밴드) + 트러블 자가보고(스팟 게이팅) + 보유 단계 → 루틴 계획.

    순서 고정(SKIN_CATEGORIES): 클렌징·토너·보습(아침·저녁) / 선크림(아침) / 스팟(저녁).
    스팟은 trouble_level로: none=단계 제외, mild=recommend, severe=medical(#8 진단 아님).
    """
    owned = set(owned_categories or [])
    level = trouble_level if trouble_level in TROUBLE_LEVELS else "none"
    band = "관리 됨" if skin_score >= 70 else "관리 필요"

    built: list[tuple[str, str]] = []  # (category, state) — 고정 순서
    for cat in SKIN_CATEGORIES:
        if cat == "spot_bha":
            if level == "none":
                continue  # 트러블 없음 → 스팟 단계 제외
            if level == "severe":
                state = "medical"  # 안전 게이트: 제품 대신 피부과
            else:  # mild
                state = "owned" if cat in owned else "recommend"
        else:
            state = "owned" if cat in owned else "recommend"
        built.append((cat, state))

    steps = [
        SkinStep(category=cat, order=i, state=state, time_of_day=SKIN_STEP_TIME[cat])
        for i, (cat, state) in enumerate(built, start=1)
    ]
    return SkinPlan(band=band, steps=steps, medical_routing=(level == "severe"))
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_skin_bfull.py -v`
Expected: PASS (갱신 2 + 신규 3 + 기존 mild/severe/band/routine 전부).

- [ ] **Step 5: 커밋**

```bash
git add backend/app/services/skin_step_mapping.py backend/tests/test_skin_bfull.py
git commit -m "feat(skin): 루틴 재구성(클렌징·토너·보습·선크림·스팟) + time_of_day, 진정 제외"
```

---

## Task 2: 백엔드 — 스캔 payload에 time_of_day

**Files:**
- Modify: `backend/app/main.py` (`_skin_step_payload`)

- [ ] **Step 1: _skin_step_payload에 time_of_day 추가**

`backend/app/main.py`의 `_skin_step_payload` 반환 dict에 `time_of_day`를 추가:
```python
    return {
        "category": s.category,
        "order": s.order,
        "state": s.state,
        "time_of_day": s.time_of_day,
        "product_primary": primary,
        "product_alt": alt,
        "rest": rest,
    }
```

- [ ] **Step 2: 전체 백엔드 스위트 회귀**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest -q`
Expected: PASS (전부). 스캔 직렬화에 키 추가는 기존 단언을 깨지 않는다.

- [ ] **Step 3: 커밋**

```bash
git add backend/app/main.py
git commit -m "feat(scan): skin 단계 직렬화에 time_of_day 동봉"
```

---

## Task 3: 카탈로그 로더 — 토너 시트 등록

**Files:**
- Modify: `backend/app/seed_catalog.py` (`CATEGORY_SHEETS`)
- Test: `backend/tests/test_catalog_loader.py`

- [ ] **Step 1: 실패 테스트 작성**

`backend/tests/test_catalog_loader.py` 끝에 추가:
```python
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
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_catalog_loader.py -v`
Expected: FAIL — `CATEGORY_SHEETS`에 토너 없음.

- [ ] **Step 3: CATEGORY_SHEETS에 토너 추가**

`backend/app/seed_catalog.py`의 `CATEGORY_SHEETS` 딕셔너리 끝에 추가:
```python
    "피부⑥토너": ("skin", "toner"),
```

- [ ] **Step 4: 테스트 통과 + 로더 회귀**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_catalog_loader.py -v`
Expected: PASS (토너 매핑/적재 + 기존 38개 회귀; 실제 워크북에 토너 시트가 없어도 graceful skip).

- [ ] **Step 5: 커밋**

```bash
git add backend/app/seed_catalog.py backend/tests/test_catalog_loader.py
git commit -m "feat(catalog): 토너 카테고리 시트(피부⑥토너→skin/toner) 로더 등록"
```

---

## Task 4: 프론트 — 타입 + SkinPlanView(토너/칩)

**Files:**
- Modify: `frontend/src/api.ts` (`SkinStep`)
- Modify: `frontend/src/screens/SkinPlanView.tsx`
- Test: `frontend/src/screens/SkinPlanView.test.tsx`

- [ ] **Step 1: 실패 테스트 — fixture를 새 계약으로 갱신 + 칩 테스트**

`frontend/src/screens/SkinPlanView.test.tsx`의 `plan()` fixture의 `steps`를 교체(각 step에 `time_of_day` 추가, soothing→toner):
```tsx
    steps: [
      {
        category: "cleansing", order: 1, state: "recommend", time_of_day: "both",
        product_primary: {
          id: "p1", name: "독도 클렌저", category: "cleansing", price_band: "₩15,000",
          source_url: "https://example.com/p1", edu_note: "약산성", is_starter: true,
        },
        product_alt: null, rest: [],
      },
      { category: "toner", order: 2, state: "recommend", time_of_day: "both", product_primary: null, product_alt: null, rest: [] },
      { category: "moisture", order: 3, state: "owned", time_of_day: "both", product_primary: null, product_alt: null, rest: [] },
      { category: "suncream", order: 4, state: "recommend", time_of_day: "am", product_primary: null, product_alt: null, rest: [] },
      { category: "spot_bha", order: 5, state: "medical", time_of_day: "pm", product_primary: null, product_alt: null, rest: [] },
    ],
```
"준비중" 테스트에서 클릭 대상을 진정→토너로 교체:
```tsx
  it("a recommend step WITHOUT a product shows the '준비중' placeholder when expanded", () => {
    render(<SkinPlanView plan={plan()} />);
    fireEvent.click(screen.getByText("토너"));
    expect(screen.getByText(/준비중/)).toBeTruthy();
  });
```
그리고 `describe` 안에 칩 테스트 추가:
```tsx
  it("단계별 아침/저녁 칩을 보여준다", () => {
    render(<SkinPlanView plan={plan()} />);
    expect(screen.getByText("토너")).toBeTruthy();          // 토너 단계 노출
    expect(screen.queryByText("진정")).toBeNull();          // 진정 제외
    expect(screen.getAllByText("아침·저녁").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("아침")).toBeTruthy();          // 선크림
    expect(screen.getByText("저녁")).toBeTruthy();          // 스팟
  });
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/screens/SkinPlanView.test.tsx`
Expected: FAIL — time_of_day 타입 없음 / 토너·칩 미렌더.

- [ ] **Step 3: api.ts 타입 갱신**

`frontend/src/api.ts`의 `SkinStep` 인터페이스를 갱신:
```typescript
export interface SkinStep {
  category: string; // cleansing|toner|moisture|suncream|spot_bha
  order: number; // 1..N (루틴 순서)
  state: SkinStepState;
  time_of_day: "both" | "am" | "pm"; // 아침/저녁 칩
  product_primary: ProductCard | null;
  product_alt: ProductCard | null;
  rest: ProductCard[];
}
```

- [ ] **Step 4: SkinPlanView.tsx — STEP_META/ORDERED_CATS/칩**

`STEP_META`를 교체(토너 추가, 진정 제거):
```typescript
const STEP_META: Record<string, { name: string; sub: string }> = {
  cleansing: { name: "클렌징", sub: "약산성 세안으로 시작" },
  toner: { name: "토너", sub: "수분결 정돈" },
  moisture: { name: "보습", sub: "올인원 한 개로 끝" },
  suncream: { name: "선크림", sub: "아침 마지막 단계" },
  spot_bha: { name: "스팟 케어", sub: "트러블 정도 확인" },
};
const ORDERED_CATS = ["cleansing", "toner", "moisture", "suncream", "spot_bha"];

// 시간대 칩 라벨.
const TIME_LABEL: Record<string, string> = { both: "아침·저녁", am: "아침", pm: "저녁" };
```

단계 헤더(아코디언 버튼) 안, 이름/sub를 감싼 `<span style={{ flex: 1 }}>` 바로 다음(▾ 화살표 앞)에 칩을 추가:
```tsx
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: "var(--nl-accent)",
                  background: "var(--nl-accent-soft)",
                  borderRadius: 99,
                  padding: "2px 8px",
                  marginRight: 8,
                  whiteSpace: "nowrap",
                }}
              >
                {TIME_LABEL[step.time_of_day] ?? "아침·저녁"}
              </span>
```
(나머지 아코디언/owned/medical/제품 펼침 로직은 그대로 둔다.)

- [ ] **Step 5: 테스트 통과 + 타입체크 + 전체 스위트**

Run: `cd frontend && npx vitest run src/screens/SkinPlanView.test.tsx`
Expected: PASS.
Run: `cd frontend && npx tsc --noEmit && npx vitest run`
Expected: tsc 0 에러, 전체 PASS.

- [ ] **Step 6: 커밋**

```bash
git add frontend/src/api.ts frontend/src/screens/SkinPlanView.tsx frontend/src/screens/SkinPlanView.test.tsx
git commit -m "feat(skin): 결과화면 루틴에 토너 단계 + 아침/저녁 칩(진정 제외)"
```

---

## Task 5: 엑셀 — `피부⑥토너` 시트 신규 생성

**Files:**
- Modify: `docs/newlook_product_scoring.xlsx` (시트 추가; 백업 후)

- [ ] **Step 1: 엑셀 닫힘 확인 + 백업**

Run:
```bash
cd /c/Users/power/Projects/Groom-pick
(ls docs/'~$newlook_product_scoring.xlsx' 2>/dev/null && echo "OPEN-STOP" && exit 1) || cp docs/newlook_product_scoring.xlsx docs/newlook_product_scoring.backup-toner.xlsx
```
Expected: 백업 생성(잠금파일 있으면 중단하고 mj에게 닫아달라고 요청).

- [ ] **Step 2: 토너 시트 생성(헤더만, 다른 카테고리 시트와 동일 포맷)**

Run:
```bash
cd /c/Users/power/Projects/Groom-pick/backend && PYTHONIOENCODING=utf-8 ./.venv/Scripts/python.exe -X utf8 -c "
import openpyxl
from pathlib import Path
p=Path('../docs/newlook_product_scoring.xlsx')
wb=openpyxl.load_workbook(p, data_only=False)
if '피부⑥토너' in wb.sheetnames:
    print('이미 있음 — 스킵')
else:
    ws=wb.create_sheet('피부⑥토너')
    ws['A1']='피부⑥토너'
    ws['A2']='토너 = 수분결 정돈(아침·저녁 기본축). 입문 친화: 가벼운 약산성/저자극 우선.'
    hdr=['#','제품명','티어','안전성\n(0-5)','검증신호\n(0-5)','가격\n(0-5)','signal정합\n(0-5)','score100\n(자동)','확인가격','리뷰수/평점','판매처','단독?','메모','edu_note (직접 작성)','링크']
    for j,h in enumerate(hdr, start=1):
        ws.cell(row=4, column=j, value=h)
    wb.save(p)
    print('피부⑥토너 시트 생성 완료(헤더 4행)')
"
```
Expected: "피부⑥토너 시트 생성 완료".

- [ ] **Step 3: 로더가 인식하는지 검증(빈 시트 → 0개, graceful)**

Run:
```bash
cd /c/Users/power/Projects/Groom-pick/backend && PYTHONIOENCODING=utf-8 ./.venv/Scripts/python.exe -c "
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
import app.models
from app.db import Base
from app.models.catalog import Product
from app.seed_catalog import load_category_sheets
eng=create_engine('sqlite://', connect_args={'check_same_thread':False}, poolclass=StaticPool)
Base.metadata.create_all(eng); s=sessionmaker(bind=eng)()
print(load_category_sheets(s))
print('toner 제품:', s.scalar(select(func.count()).select_from(Product).where(Product.category=='toner')))
"
```
Expected: created가 기존과 동일(토너 빈 시트라 toner 0개), 예외 없음.

> 코드 변경 없음 → 이 태스크는 커밋 없음(xlsx 바이너리는 mj 데이터라 스테이징하지 않음).

---

## Task 6: dev DB 재적재 + 전체 검증

**Files:** (없음 — 검증)

- [ ] **Step 1: 운영 Postgres 재적재**

Run: `cd backend && ./.venv/Scripts/python.exe -m app.seed_catalog`
Expected: 기존 38개 그대로(토너 빈 시트 → toner 0). 예외 없음.

- [ ] **Step 2: 전체 스위트 최종 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest -q` (PASS)
Run: `cd frontend && npx vitest run && npx tsc --noEmit` (PASS, 0 에러)

- [ ] **Step 3: 앱 육안(선택)**

스캔 → 피부 결과에서 클렌징·토너·보습·선크림(아침)·스팟(저녁) 순 + 칩 표시, 토너는 "추천 준비중"(제품 채우기 전) 확인.

---

## Self-Review (작성자 체크)

- **Spec 커버리지**: §4.1=Task1, §4.2=Task2, §4.3=Task3+Task5, §4.4=Task4.3, §4.5=Task4.4. 토너 엑셀=Task5. 테스트=각 태스크. 누락 없음.
- **Placeholder**: 모든 코드 단계 실제 코드 포함. 없음.
- **타입/이름 일관**: `time_of_day`("both"|"am"|"pm")가 SkinStep(백 dataclass)·_skin_step_payload·api.ts·SkinPlanView·테스트에서 동일. `SKIN_CATEGORIES`=(cleansing,toner,moisture,suncream,spot_bha)와 `ORDERED_CATS` 일치. `SKIN_STEP_TIME` 키가 SKIN_CATEGORIES와 일치.
- **회귀 안전**: recommendation_rules.json·진정 데이터 무수정(범위 밖). test_skin_bfull의 soothing 단언 2곳만 toner로 갱신. test_skin_catalog_resolution은 soothing/spot_bha 그대로 통과(카탈로그 데이터 보존). 스캔 payload 키 추가는 비파괴적.
