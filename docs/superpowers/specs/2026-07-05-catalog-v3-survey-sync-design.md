# 설계 스펙 — v3 slot 카탈로그 ↔ 설문 서비스 연결

> **기준일** 2026-07-05
> **근거 문서** `docs/CC_handoff_catalog_v3_sync_v1_1.md`(v1.1 실행 확정본), `docs/baumann_male_64.json`(엔진 계약), `docs/groompick_catalog_v3.xlsx`(URL 채움 최종본)
> **충돌 우선순위** `baumann_male_64.json` > `groompick_catalog_v3.xlsx` > 핸드오프 문서 > 본 스펙
> **상태** 브레인스토밍 확정 → 구현 계획(writing-plans) 대기

---

## 0. 목표와 범위

### 목표
바우만 설문 결과를 v3 slot 카탈로그(실제 구매 가능한 제품)와 **제대로 연결**한다. 설문 완주 → pole 기반 slot 라우팅 → slot별 제품 랭킹 → 결과화면에 구매 링크아웃 카드.

### 범위 (확정)
- **두 설문 퍼널 모두 업데이트**
  1. **퀵 퍼널**: `/start`(IntakeSurvey 12문항) → `POST /api/skin-report` → `/report`(SkinReport)
  2. **정밀 퍼널**: `/skin-analysis`(64문항) → `POST /api/skin-report-full` → 인라인 리포트
- **batch 1 = 12슬롯**: CL-O, CL-S, TO-O, TO-S, MO-O, MO-OS, MO-D, MO-DS, SU-O, SU-D, SU-S, SE-H
- **batch 2 defer**: SE-P, SE-WR, SE-WS, SO-S, SP-O, OIL-D (코드에 slot만 예약, 라우팅 OFF, 시드 skip)

### Non-goals (절대 수정 금지)
- **scan(셀피) 경로**: `map_skin_steps` · `rank_products` · `_skin_step_payload` · 기존 `category` 어휘 제품. 전부 불변.
- **채점 엔진**: `baumann_engine.score()`(“decide_branch”) · `score_baumann()` · 64/12문항 instrument JSON. 불변.
- **기존 `resolve_routine`(category 어휘)**: 남겨둠 — care_directions 텍스트 산출에 계속 사용(§6 참고).
- batch 2 슬롯 제품 소싱/라우팅.

---

## 1. 현행 구조 실측 (설계 근거)

| 관심사 | 현재 | 비고 |
|---|---|---|
| 채점(“decide_branch”) | `baumann_engine.score()` → `ScoreResult(axis_sums, poles, strengths, type_code)` | `poles` 산출 ✅. 수정 금지 |
| 퀵 채점 | `services/baumann.py::score_baumann()` → `BaumannProfile(flags={combination, dehydration}, …)` | `dehydration = (q2=="yes")` — SE-H 신호원 |
| 루틴 리졸버 | `baumann_routine.py::resolve_routine(type, gate, flags)` → `{base, addons}` (category 어휘) | 두 설문 경로 공유. 유지(care 텍스트용) |
| 퀵 제품 조회 | `main.py::_routine_payload()` — `Product.axis=="skin" AND category==cat` | slot 조회로 교체 대상 |
| 정밀 제품 조회 | `main.py::submit_skin_report_full()` + `baumann_full_payload.build_full_report()` — category | slot 조회로 교체 대상 |
| slot 랭킹 | 없음 | 신규 |
| 제품 모델 | `models/catalog.py::Product` — `category`(NOT NULL), `axis`, `tier`, `price_krw`, `vendor`, `source_url`, `edu_note`(nullable), `score100`, `price_band`, `is_starter`, `rating` | slot 컬럼군 신규 |
| 마이그 head | `0015_user_baumann_type` (0013은 미머지 브랜치, main엔 없음) | 0016은 0015에 연결 |
| 결과화면(퀵) | `SkinReport.tsx` — 루틴 단계 **이름만** 렌더, 카드/가격/링크/태그 없음 | 제품 공백 |
| 결과화면(정밀) | `SkinAnalysis.tsx` — `ProductPicks` 풀 카드 + effect_tags(pole 기반) + care_directions. 별명·type_code 노출(D3) | 제품 소스만 slot으로 |
| 제품 카드 | `api.ts::ProductCard` = {id,name,category,price_band,source_url,vendor,edu_note,is_starter,image_url}. `ProductPicks.tsx` 렌더 + link_clicked 로깅 | brand/ingredients/price_krw 가산 |

### 문서 가정 ↔ 실제 갭 (반영 완료)
1. 문서의 `purchase_url` = 실제 기존 **`source_url`** 컬럼. 0016은 새 URL 컬럼을 만들지 않는다. 프론트도 `source_url`을 읽음 → 재사용.
2. 문서의 `edu_note DROP NOT NULL`은 모델상 이미 `nullable=True` → **no-op, 스킵**.
3. 문서의 “decide_branch/resolve_routine”은 실제 `baumann_engine.score()`(poles) + 신규 `resolve_base_slots`로 매핑.

---

## 2. 마이그레이션 `0016_product_slot_catalog`

**파일** `backend/migrations/versions/0016_product_slot_catalog.py`, `down_revision = "0015_user_baumann_type"`.
SQLite 테스트 호환 위해 `batch_alter_table`(0010 선례). 전부 가산·nullable. ASCII-only 주석(cp949 콘솔 크래시 방지 선례).

```sql
ALTER TABLE products ADD COLUMN slot_id      text;   -- 예: 'CL-O'
ALTER TABLE products ADD COLUMN routing_code text;   -- 예: 'low_ph_sebum_control' (02시트 룩업)
ALTER TABLE products ADD COLUMN brand        text;
ALTER TABLE products ADD COLUMN axis_oildry  text;   -- slot_id 파생, 분석용(필터 금지)
ALTER TABLE products ADD COLUMN axis_sens    text;   -- slot_id 파생, 분석용(필터 금지)
ALTER TABLE products ADD COLUMN ingredients  text;   -- 핵심성분(요약)
CREATE INDEX idx_products_slot ON products(slot_id);
-- edu_note DROP NOT NULL: 이미 nullable → 스킵
-- purchase_url: 기존 source_url 재사용 → 신규 컬럼 없음
```

**모델 업데이트** `models/catalog.py::Product`에 위 6개 컬럼 `Mapped[Optional[str]]` 추가.

---

## 3. 시드 스크립트 `backend/app/seed_catalog_v3.py`

`docs/groompick_catalog_v3.xlsx` 읽어 **batch-1 12슬롯만** `products` upsert. 멱등(id 충돌 시 갱신).

### 입력 시트
- `03_카탈로그` (22열, header=row0): 제품 데이터.
- `02_슬롯기준`: `슬롯ID`(col0) → `라우팅코드`(col4) 룩업.

### 컬럼 매핑 (`03_카탈로그` → `products`)
| 시트 컬럼 | products | 처리 |
|---|---|---|
| 슬롯ID | `slot_id` | batch-1 12슬롯만. 그 외 slot 행 skip |
| (02시트 라우팅코드 룩업) | `routing_code` | slot_id로 조인 |
| 티어 | `tier` | 'T1'/'T2'/'T3' |
| 제품명 | `name` | **빈 값이면 행 skip** (MO-D/MO-DS T3 자리표시) |
| 브랜드 | `brand` | |
| 핵심성분(요약) | `ingredients` | |
| 가격(원) | `price_krw` | int 캐스팅 |
| 판매처 | `vendor` | |
| 제품링크(URL) | `source_url` | **빈 값이면 행 skip**. `http` 미시작 시 `https://` 자동 접두(SE-H T3 보정) |
| 총점(자동) | `score100` | int; 빈 값이면 None (MO-DS T1/T2 — §9 참고) |
| (파생) | `axis_oildry` | slot 접미 O→'O', D→'D', 그 외 None |
| (파생) | `axis_sens` | `*-S`/`*-OS`/`*-DS`→'S', `*-O`/`*-D`→'R', SE-H→None |
| (고정) | `category` | **`slot_id` 값으로 채움**(NOT NULL 충족; scan의 category 어휘와 미충돌) |
| (고정) | `edu_note` | None(추후 mj 작성; 노출 게이트 아님) |
| (고정) | `axis` | `'skin'` (기존 skin 제품과 동일 축) |
| 용량·메모 | — | 미저장(비노출) |

**id 규칙** `prod_skin_{slot_id 소문자, '-'→'_'}_{tier 소문자}` — 예 `prod_skin_mo_os_t1`.

**upsert** id로 SELECT → 있으면 update, 없으면 insert. 마지막에 1회 commit.

**가드레일(§7)** 구조적 스킵(빈 name/URL)만 강제. 성분 기반(스피큘·시카 민감슬롯 금지 등)은 batch-1 카탈로그가 mj 작성·검수분이라 비차단 경고 로그로만. 크롤링 없음(가격·리뷰 시트값 그대로).

---

## 4. slot 리졸버 `backend/app/services/slot_routine.py` (신규)

핸드오프 §4 그대로. `baumann_routine.py`(category)와 병렬 공존.

```python
ADDON_ENABLED = {"SE-H"}   # batch 2에서 여기에 추가만 하면 켜짐(주석처리 금지)

# 표시용 라벨/시간대
SLOT_CATEGORY_LABEL = {"CL": "클렌징", "TO": "토너", "MO": "보습", "SU": "선크림", "SE-H": "수분세럼"}
SLOT_TIME = {"CL": "both", "TO": "both", "MO": "both", "SU": "am", "SE-H": "both"}

def resolve_base_slots(poles: dict) -> list[str]:
    oily = poles["OD"] == "O"
    sens = poles["SR"] == "S"
    cleanser = "CL-O" if (oily and not sens) else "CL-S"
    toner    = "TO-O" if (oily and not sens) else "TO-S"
    moist    = ("MO-OS" if (oily and sens) else
                "MO-O"  if oily else
                "MO-DS" if sens else "MO-D")
    suncream = "SU-S" if sens else ("SU-O" if oily else "SU-D")
    return [cleanser, toner, moist, suncream]      # 순서 고정 CL→TO→MO→SU

def resolve_addon_slots(poles: dict, signals: dict) -> list[str]:
    add = []
    if "SE-H" in ADDON_ENABLED and signals.get("dehydrated"):
        add.append("SE-H")
    return add
```

**최종 단계 순서** base `[CL, TO, MO, SU]` + SE-H 활성 시 **토너 다음 삽입** → `[CL, TO, SE-H, MO, SU]`.

### SE-H 신호원 (dehydrated) — 퍼널별 파생 (애플리케이션 레이어, 엔진 무수정)
- **퀵**: `signals["dehydrated"] = profile.flags["dehydration"]` (= `q2=="yes"`).
- **정밀(64문항)**: 원답에서 파생 —
  `dehydrated = (poles["OD"] == "O") and (answer_of("OD_10") == "b")`  (OD_10 'b' = “수부지(겉기름 속당김)”).
  → 두 퍼널 모두 수부지 유저가 SE-H를 받아 **패리티**.

---

## 5. slot 랭킹 `backend/app/services/slot_product_rank.py` (신규)

```sql
SELECT * FROM products
WHERE slot_id = :slot AND source_url IS NOT NULL
ORDER BY score100 DESC;   -- + 결정론 2차 정렬(아래)
```

- **slot_id 단일 필터** + source_url NOT NULL. axis/category 필터 금지(§5).
- **결정론 2차 정렬**: `score100 DESC NULLS LAST, tier ASC, name ASC`.
  이유: MO-DS T1/T2가 시트에서 총점 공백(NULL) → 순서 불확정 방지(§9). score-우선 의도 유지.
- 반환 정렬 리스트: `[0]=T1 primary`, `[1]=T2 alt`, `[2:]=T3+ rest`.

시그니처 예: `rank_slot_products(session, slot_id) -> list[Product]` (순수 read, commit 없음, 빈 리스트 graceful).

---

## 6. 엔드포인트 배선

### 6.1 퀵 — `main.py::_routine_payload(session, profile)`
category 루프 → slot 루프로 교체.

```
poles   = {"OD": bt[0], "SR": bt[1], "PN": bt[2], "WT": bt[3]}   # bt = profile.baumann_type
signals = {"dehydrated": profile.flags["dehydration"]}
slots   = resolve_base_slots(poles); addon = resolve_addon_slots(poles, signals)
ordered = insert_seh_after_toner(slots, addon)                    # [CL, TO, (SE-H), MO, SU]
severe  → steps = []                                             # 기존 SAFE_DERM 유지
각 slot: ranked = rank_slot_products(session, slot)
         primary=ranked[0], alt=ranked[1], rest=ranked[2:]
step = {slot_id, category(라벨), time_of_day, product_primary, product_alt, rest}
```
- **edu_note 노출 게이트 제거**(§6): `source_url` 존재만으로 노출(랭커가 이미 보장). 기존 `shown = [p for p if edu_note]` 필터 제거.
- 반환 `routine = {base: [slots], addons: [slots], steps: [...]}`.
- **effect_tags 추가**: `_skin_report_payload`에 `effect_tags: list[str]` 신규. pole→`user_facing_tags` 맵으로 산출(정밀 `build_full_report`와 동일 로직·동일 맵). 퀵 12문항도 4 pole(OD/SR/PN/WT)을 내므로 태그 맵 재사용 가능(맵은 pole 키 O/D/S/R/P/N/W/T — 도구 무관 공용). 소스는 `baumann_male_64.json::routing.user_facing_tags`를 공용 상수로.

### 6.2 정밀 — `submit_skin_report_full()` + `build_full_report()`
- `resolve_routine(...)` 결과는 **care_directions 텍스트 산출에만 계속 사용**(aging/pigment 조언 유지 — 퇴행 방지).
- **제품 소스만** slot으로 교체:
  ```
  poles   = result.poles
  signals = {"dehydrated": (poles["OD"]=="O" and answer_of(answers,"OD_10")=="b")}
  ordered = insert_seh_after_toner(resolve_base_slots(poles), resolve_addon_slots(poles, signals))
  products_by_slot = { slot: [product_card(rank_slot_products(session, slot)[0])] for slot in ordered if ranked }
  ```
- `build_full_report(inst, result, products_by_slot, routing=...)`:
  - `products`는 slot 순서대로 T1 1개씩(flat) — **정밀 화면 UI 최소 변경**(현재도 flat `ProductCard[]`).
  - `effect_tags`(pole 기반)·`care_directions`(pole/addon 기반)·별명·type_code·axes = **현행 유지**(D3, §6 숨김 규칙은 퀵 전용).

---

## 7. 프론트엔드

### 7.1 `api.ts` 타입
- `ProductCard`에 가산(옵셔널, 타 화면 무영향): `brand?: string|null`, `ingredients?: string|null`, `price_krw?: number|null`.
- `RoutineStep` 확장: `{ slot_id, category, time_of_day, product_primary: ProductCard|null, product_alt: ProductCard|null, rest: ProductCard[] }` (기존 단일 `product` 대체).
- `SkinReport`에 `effect_tags: string[]` 추가.

### 7.2 `ProductPicks.tsx` / `PickRow` (공용, 가산 렌더)
`brand`·`ingredients`·`price_krw`가 있으면 카드에 표기(없으면 기존대로). 가격: `price_krw` 있으면 `₩{toLocaleString}`, 없으면 `price_band` 폴백. link_clicked 로깅·링크아웃 기존 유지. 타 화면(스캔·정밀)은 필드 부재 시 현행과 동일.

### 7.3 `SkinReport.tsx` (`/report`)
- 이름-only 루틴 → **실제 카드**: 제품명·브랜드·가격·핵심성분(요약)·구매 링크아웃. 각 step은 `ProductPicks`(primary + “다른 옵션”(alt) + “더 보기”(rest)) 재사용.
- **effect_tags 칩** 상단 노출(정밀과 동일 스타일).
- **progressive disclosure**(§6): 코어 3단계(클렌징·보습·선크림) 기본 노출, **“전체 루틴 보기”**로 토너(+활성 시 SE-H) 확장. 확장/코어 판정은 프론트가 step.category로(‘토너’·‘수분세럼’ = 확장).
- 불변식: type_code·별명·점수 헤드라인·진단 언어 비노출(현행 유지 + 새 카드 누출 금지). `type_name`(친근 라벨)은 현행 유지.

### 7.4 `SkinAnalysis.tsx` (`/skin-analysis`)
- 변경 최소: `report.products`가 slot 소스로 바뀌어도 기존 `ProductPicks` 그대로 렌더. brand/ingredients/price는 7.2 강화로 자동 반영. 별명·type_code·axes·care_directions 현행 유지.

---

## 8. 테스트

### 백엔드
- **slot 리졸버**: OSNT→[CL-S,TO-S,MO-OS,SU-S], ORPW→[CL-O,TO-O,MO-O,SU-O], DRNT→[CL-S,TO-S,MO-D,SU-D], DSPW→[CL-S,TO-S,MO-DS,SU-S] (01_타입맵·§8 체크리스트 1:1).
- **SE-H 게이트**: 퀵 `flags.dehydration=True`→SE-H(토너 다음), False→없음. 정밀 `OD=='O' & OD_10=='b'`→SE-H, 아니면 없음.
- **slot 랭킹**: slot 필터·source_url NULL 제외·score DESC·결정론 2차 정렬(동점/NULL 케이스).
- **시드**: 멱등, 빈 name/URL 행 skip, https 자동접두, routing_code 룩업, batch-2 slot 미시드, id 규칙.
- **`/api/skin-report` 페이로드**: 슬롯·카드·effect_tags 존재, type_code/별명 누출 0.
- **`/api/skin-report-full` 페이로드**: 제품 slot 소스, care_directions·별명·type_code 유지, SE-H 파생.
- **회귀**: scan 경로·`rank_products`·`map_skin_steps`·64/12 채점 불변. `alembic upgrade head` 라운드트립(SQLite) 통과.

### 프론트 / E2E
- 빌드 통과 + 부분 스테이징 빌드검증. `/report` 4~5카드 렌더·링크아웃·태그·progressive disclosure 수동 확인(§8 체크리스트).

---

## 9. 알려진 데이터 이슈 (mj 보고)
- **MO-DS T1·T2 총점(자동) 공백**: `03_카탈로그` rows 24·25에서 가격점수·총점 비어 `score100=NULL`로 시드됨. 랭킹은 2차 정렬(tier ASC)로 결정론 유지되나, **시트에서 총점 채우면 정확도↑**. (스코어링은 시트 자동수식 소관 — 코드 미개입.)
- MO-D T3·MO-DS T3 자리표시 행은 정상 skip.

---

## 10. 배포 순서 (필수)
1. **prod Supabase에 0016 먼저 적용** (`alembic upgrade head`).
2. `seed_catalog_v3.py` 실행(시드).
3. 그다음 백엔드 배포/머지 + 프론트 배포.
- 역순 시 slot 조회가 없는 컬럼을 참조해 500. (deployment-prod 메모리 주의.)

## 11. 검증 체크리스트 (mj 화면 확인용, §8 확장)
- [ ] 퀵 OSNT → CL-S·TO-S·MO-OS·SU-S 4카드, 링크 정상
- [ ] 퀵 ORPW → CL-O·TO-O·MO-O·SU-O (SE-P·SE-WR 미노출 = defer 정상)
- [ ] 퀵 DRNT → CL-S·TO-S·MO-D·SU-D / DSPW → CL-S·TO-S·MO-DS·SU-S
- [ ] 퀵 SE-H: `q2=yes` 유저만 토너 다음 5번째 카드
- [ ] 정밀 수부지(OD=O & OD_10=b) 유저 → SE-H 노출; 그 외 base 4
- [ ] 정밀 별명·type_code·care_directions 현행 유지(퇴행 없음)
- [ ] 퀵 결과화면에 별명·점수·“진단” 문구 없음
- [ ] scan(셀피) 경로 회귀 없음
- [ ] SE-H T3 링크 클릭 → 쿠팡 정상 랜딩(스킴 보정)
