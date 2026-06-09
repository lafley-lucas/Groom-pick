# Groom-pick — 피부 루틴 재설계(아침/저녁 + 토너 신규) 설계

- 날짜: 2026-06-09
- 브랜치: feat/product-alternatives (이어서)
- 한 줄 요약: 피부 루틴을 입문남 타겟에 맞춰 **클렌징→토너→보습→선크림(아침)→스팟(저녁)**으로 재구성한다. 토너 단계를 신규 추가하고, 각 단계에 아침/저녁 칩을 단다. 진정 단계는 루틴에서 제외(데이터는 보존).

## 1. 배경 / 현재

`map_skin_steps`(skin_step_mapping.py)는 mj 영역의 STUB로, 현재 5단계 평면 목록을 만든다:
`SKIN_CATEGORIES = (cleansing, soothing, spot_bha, moisture, suncream)`. 아침/저녁 구분이 없고,
토너 단계가 없으며, 진정이 포함돼 있다. 제품은 `main.py::_skin_step_payload` → `_resolve_skin_products`
(카테고리별 tier 해석)로 채워진다. 프론트 `SkinPlanView`가 5단계 아코디언으로 렌더한다.

## 2. 결정 (확정)

- 단계 순서(단일 목록): **1.클렌징 2.토너 3.보습 4.선크림 5.스팟**.
- 시간대 칩: 클렌징/토너/보습 = **아침·저녁**, 선크림 = **아침**, 스팟 = **저녁**.
- 스팟(BHA)은 기존 트러블 자가보고 게이팅 유지: `none`=단계 제외, `mild`=recommend, `severe`=medical(피부과, #8).
- 진정(soothing)은 **루틴에서 제외**. 단 카탈로그 데이터(피부②진정 시트/제품)와 `recommendation_rules.json`은 **건드리지 않는다**(노출만 중단; 일단).
- 아침/저녁 표현 = **한 목록 + 단계별 칩**(별도 두 리스트 아님).
- 토너 제품 데이터 = **엑셀에 `피부⑥토너` 시트 신규 생성**(다른 카테고리 시트와 동일 포맷). 채워지기 전엔 토너 단계가 "추천 준비중".

## 3. 절대 제약 (불변)

- **#8**: 진단 금지. 스팟 severe는 제품 대신 피부과 안내(기존 medical 분기 유지).
- **M5**: 절대점수 비노출. 단계/밴드 라벨만.
- **#5 / #7**: 광고 0, 외부 링크아웃만(기존 ProductMini 유지).
- **계약 변경은 조율**: SKIN_CATEGORIES/SkinStep 필드 변경은 map_skin_steps(백)·main(직렬화)·api.ts(타입)·SkinPlanView(렌더)·테스트를 한 번에 맞춘다.

## 4. 설계

### 4.1 백엔드 — `skin_step_mapping.py`

- `SKIN_CATEGORIES = ("cleansing", "toner", "moisture", "suncream", "spot_bha")` (확정 순서; soothing 제거, toner 추가).
- 시간대 매핑(모듈 상수):
  ```python
  SKIN_STEP_TIME = {
      "cleansing": "both", "toner": "both", "moisture": "both",
      "suncream": "am", "spot_bha": "pm",
  }
  TIME_OF_DAY = ("both", "am", "pm")  # 허용값(계약)
  ```
- `SkinStep` 데이터클래스에 **`time_of_day: str = "both"`** 필드 추가(기존 필드 유지).
- `map_skin_steps(skin_score, trouble_level, owned_categories=None)` 재작성:
  - `band` = 기존 그대로(`>=70 → "관리 됨"`, else "관리 필요").
  - 고정 순서(SKIN_CATEGORIES)로 순회:
    - `spot_bha`: `none`→`continue`(제외), `severe`→state=`medical`, `mild`→`owned` if owned else `recommend`.
    - 그 외: `owned` if cat in owned else `recommend`.
    - `time_of_day = SKIN_STEP_TIME[cat]`.
  - `order`는 제외 후 1..N 재번호. `medical_routing = (trouble == "severe")`.
- 시그니처/반환타입(SkinPlan/SkinStep) 유지. 변경점은 SKIN_CATEGORIES 값과 `time_of_day` 추가뿐.

### 4.2 백엔드 — `main.py`

- `_skin_step_payload`에 `"time_of_day": s.time_of_day` 추가.
- 카테고리 별칭(`_SKIN_STEP_TO_CATALOG_CATEGORY`)은 그대로(cleansing→gentle_cleanser 등). **토너는 별칭 불필요** — 단계 카테고리도 카탈로그 카테고리도 `toner`.

### 4.3 카탈로그 로더 — `seed_catalog.py`

- `CATEGORY_SHEETS`에 `"피부⑥토너": ("skin", "toner")` 추가.
- 시트가 없거나 비어 있으면 기존대로 graceful skip(토너 제품 0 → 단계 "추천 준비중").
- 엑셀 작업: `피부⑥토너` 시트를 신규 생성(헤더 4행: #, 제품명, 티어, 안전성, 검증신호, 가격, signal정합, score100, 확인가격, 리뷰수/평점, 판매처, 단독?, 메모, edu_note (직접 작성), 링크). 제품 행은 빈 채로 두고 mj가 채운다. **원본 백업 후** 작업.

### 4.4 프론트 — `api.ts`

- `SkinStep`에 `time_of_day: "both" | "am" | "pm";` 추가. `category` 주석을 `cleansing|toner|moisture|suncream|spot_bha`로 갱신.

### 4.5 프론트 — `SkinPlanView.tsx`

- `STEP_META`: `toner: { name: "토너", sub: "수분결 정돈" }` 추가, `soothing` 제거. `ORDERED_CATS`(루틴 머지 체크박스) = `["cleansing","toner","moisture","suncream","spot_bha"]`.
- 각 단계 헤더에 **시간대 칩** 렌더: `both`→"아침·저녁", `am`→"아침", `pm`→"저녁"(작은 pill, 신호등색 금지 — accent-soft 톤).
- 나머지(아코디언/owned/medical/제품 펼침) 동작 유지.

## 5. 데이터 흐름

```
POST /api/scan (face-visible)
  └ map_skin_steps(score, trouble, owned) → steps[ {category, order, state, time_of_day} ]
        cleansing(both) · toner(both) · moisture(both) · suncream(am) · spot_bha(pm, gated)
  └ _skin_step_payload: recommend면 _resolve_skin_products(category)로 primary/alt/rest 채움
        (toner는 카탈로그 'toner' 조회 — 시트 채워지면 제품, 아니면 준비중)
  └ payload.skin.steps[].time_of_day 동봉
프론트 SkinPlanView: 단계별 칩(아침/저녁) + 추천템 대표1+펼침(기존)
```

## 6. 테스트 (TDD)

- **map_skin_steps(test_skin_step_mapping 신규/확장)**: 순서=[cleansing,toner,moisture,suncream,spot_bha]; time_of_day 매핑; trouble none→spot 제외(4단계)·mild→spot recommend(pm)·severe→spot medical; soothing 부재; owned→state=owned.
- **카탈로그 로더(test_catalog_loader 확장)**: CATEGORY_SHEETS에 토너 포함, 시트 없으면 graceful(38개 회귀), 합성 토너 시트 적재 시 (skin, toner) 제품 생성.
- **스캔 직렬화(기존 스캔 테스트 회귀)**: skin.steps에 time_of_day 존재, spot 게이팅 결과 일치.
- **프론트(SkinPlanView 테스트 신규/확장)**: 5단계(또는 trouble none이면 토너 포함 4단계) 렌더, 토너 단계 표시, 칩 텍스트(아침/저녁/아침·저녁), 진정 미표시.
- **기존 skin 계약 테스트**: test_skin_catalog_resolution(별칭/가격) 유지; SKIN_CATEGORIES를 참조하는 테스트가 있으면 새 값으로 갱신.

## 7. 비범위 (YAGNI)

- `recommendation_rules.json` skin base(스킨 퀘스트 대표템) 변경 — 루틴과 별개, 이번엔 그대로(soothing 참조 잔존은 알려진 항목).
- 진정 시트/제품 삭제 — 노출만 중단, 데이터 보존.
- 실제 아침/저녁 알림(푸시) — 백로그.
- 토너 제품 큐레이션 점수 입력 — mj 작업(시트만 제공).
