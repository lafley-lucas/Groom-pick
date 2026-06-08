# Groom-pick — 추천 제품 대안(T2/T3) 노출 설계

- 날짜: 2026-06-08
- 범위: 눈썹 + 피부 전부
- 한 줄 요약: 엑셀 카테고리 시트의 T2/T3 후보 제품을 카탈로그에 적재하고, `/picks` 모아보기에서 "다른 옵션 보기"로 펼쳐 볼 수 있게 한다.

## 1. 배경 / 문제

결과 화면(`/result`)과 모아보기(`/picks`)에는 카테고리당 제품이 **단 1개**만 뜬다. 사용자가
"전동 눈썹 정리기 같은 다른 제품"을 볼 방법이 없다. 조사 결과 원인은 다음과 같다.

1. **데이터 미적재** — 엑셀(`docs/newlook_product_scoring.xlsx`)의 `눈썹` 시트에는 9개(전동
   정리기 포함), 피부 5개 카테고리 시트에도 각 4~10개 후보가 채점돼 있으나, 적재되는 것은
   `확정카탈로그` 시트의 **T1 7개**뿐이다. `seed_catalog.py` 주석대로 "T2/T3는 후속 패스"가
   미수행 상태.
2. **스키마 미적용** — 로컬 dev DB(`backend/data/newlook.db`)가 alembic `0006`에 머물러,
   `0010_product_catalog_fields`(tier/score100/axis/price_krw/vendor/review_signal)가 미적용.
3. **프론트 미구현** — `RecommendSummary`(/picks)는 각 단계의 `product_primary ?? product_alt`만
   취하고 `rest`를 무시한다. 대안을 펼치는 UI가 없다.

조사로 확인된 **이미 구현된 부분**(중요):

- 피부는 `main.py::_resolve_skin_products(category)`가 카탈로그에서 tier 순으로
  `primary(T1)/alt(T2)/rest(T3+)`를 채워 응답에 싣는다. 즉 **피부 백엔드 대안 경로는 완성**돼
  있고, 카테고리당 제품이 1개뿐이라 alt/rest가 비어 있을 뿐이다.
- `SkinStep`(프론트 타입)에는 이미 `rest: ProductCard[]` 필드가 있다.

따라서 이 작업은 신규 기능이라기보다 **(a) 데이터 채우기 + (b) 눈썹을 피부와 같은 tier 경로로
맞추기 + (c) /picks에 펼침 UI 추가**다.

## 2. 절대 제약 (불변)

- **#5**: 광고/유료노출/협찬 컬럼 없음. 제품 정렬 입력은 `tier → score100 → name`(눈썹 대안),
  피부 기존 정렬과 동일. bid/ad weight 도입 금지.
- **M5**: 절대점수 비노출. 대안 카드도 band/점수 숫자 노출 안 함(기존 `_product_card` 그대로).
- **#7**: 외부 링크아웃만(임베드 없음). 기존 `PickRow`의 `link_clicked` 적재 유지.
- **결과 화면 불변**: 대안은 `/picks`에서만. `AxisResults`/`SkinPlanView`/결과 스캔 계약 무수정.

## 3. 설계

### 3.1 마이그레이션 + 시드 단일화

- `alembic upgrade head`로 0007–0012 적용(신규 마이그레이션 불필요 — 모델·마이그레이션에 이미 존재).
- **제품의 단일 출처를 `seed_catalog.py`(엑셀 로더)로 통일**한다.
  - `seed.py`는 참조 데이터(sector/axis/guide)만 시드하고 **하드코딩 `PRODUCTS` 제거**.
  - 이유: seed.py는 이름 기반 upsert, seed_catalog.py는 `sha1(axis|category|name)` id 기반.
    둘 다 제품을 넣으면 같은 이름이 다른 id로 **중복** 적재된다. 출처를 하나로 둔다.
  - `seed.py`의 `seed()`가 제품을 시드한다고 가정하는 기존 테스트는, 참조데이터만 검증하도록
    조정하거나 카탈로그 적재는 별도 테스트(`test_catalog_loader.py`)에서 검증한다.

### 3.2 엑셀 카테고리 시트 로더 (`seed_catalog.py` 확장)

6개 카테고리 시트에서 **모든 티어**를 적재한다. 시트 → (axis, 카탈로그 카테고리) 매핑:

| 시트 | axis | category (카탈로그 어휘) |
|------|------|--------------------------|
| 눈썹 | eyebrow | trimmer |
| 피부①클렌징 | skin | gentle_cleanser |
| 피부②진정 | skin | soothing |
| 피부③스팟BHA | skin | spot_bha |
| 피부④보습올인원 | skin | moisturizer |
| 피부⑤선스틱 | skin | sunscreen |

> 카탈로그 카테고리 어휘는 `recommendation_rules.json`/`_SKIN_STEP_TO_CATALOG_CATEGORY`와 일치해야
> 한다(cleansing이 아니라 gentle_cleanser 등). 시트의 한글/번호 표기가 아니라 위 표의 코드를 저장한다.

**파싱 규칙(견고하게, 시트 레이아웃이 지저분함):**

- **헤더 행 탐지**: `제품명`과 `티어`를 동시에 포함하는 행을 헤더로 본다(시트마다 헤더 위치가 다름).
  헤더의 컬럼명으로 인덱스를 매핑한다(위치 하드코딩 금지).
- **데이터 행**: 헤더 다음 행부터, `제품명`이 비거나 `노란 칸`/`T1 =` 같은 푸터 문구가 나오면 종료.
- **필드 추출**:
  - `tier`: 셀에서 `T1|T2|T3` 정규식 추출(`"T2(전동 입문)"` → `T2`, `"베이스 T1(...)"` → `T1`).
  - `is_starter`: `tier == "T1"`.
  - 가격(`확인가격` 컬럼; 숫자/문자 혼재): 첫 숫자 그룹 → `price_krw`(int), 표시는 `₩{price_krw:,}`를
    `price_band`에 저장(기존 `_product_card`가 price_krw 우선 사용하므로 정합).
  - `score100`: int(없으면 None).
  - `rating` + `review_signal`: `리뷰수/평점` 셀 원문을 `review_signal`로 저장, 거기서 `\d\.\d`
    형태 첫 평점을 `rating`(float)으로 추출(없으면 None).
  - `vendor`: `판매처`(또는 `판매처/링크`) 셀.
  - `edu_note`: `edu_note` 셀(없거나 공백이면 None).
  - `source_url`: 기존대로 제품명 네이버쇼핑 검색 링크(엑셀에 실제 URL 칸 생기면 우선).
- **graceful skip**: 제품명/축/카테고리 중 하나라도 없으면 그 행은 건너뛴다(절대 raise 안 함).
- **id**: 기존 `_pid(axis, category, name)` 유지(이름 변경 전엔 멱등 upsert).
- **edu_note 정책**: 노출(primary/alt/rest)에는 edu_note가 필수(`_resolve_skin_products`가 이미
  edu_note 없는 행을 거른다). edu_note가 빈 T2/T3 행도 **DB에는 적재**하되, 노출 단계에서
  자연히 제외된다. (데이터는 보존, 노출만 게이트.)

### 3.3 눈썹 대안 (백엔드)

- `main.py::_resolve_skin_products(session, category)`를 **`_resolve_tiered_products(session, axis,
  category)`로 일반화**한다(쿼리에 `Product.axis == axis` 추가, 나머지 정렬/슬롯 로직 동일).
  - 피부 호출부는 `_resolve_tiered_products(session, "skin", category)`로 치환(동작 동일).
- **`eyebrow_products`(결과 화면 기본)는 현행 유지** — `rank_products(eyebrow, band, obs)`, cap 2.
  결과 화면 무변경.
- **신규 필드 `eyebrow_alternatives: ProductCard[]`**를 face-visible 스캔 payload에 추가:
  - `primary, alt, rest = _resolve_tiered_products(session, "eyebrow", "trimmer")`
  - `eyebrow_alternatives` = `[alt, *rest]`에서 None 제거하고, **이미 `eyebrow_products`에 든 id는
    제외**(중복 카드 방지).
  - 카탈로그가 비거나 대안이 없으면 빈 배열(graceful).

> 눈썹 카테고리는 룰상 항상 `trimmer`다. 룰 테이블을 우회하지 않으려면 `categories_for("eyebrow",
> band)`의 첫 카테고리를 써도 되지만, 결과가 항상 `["trimmer"]`이므로 v0에서는 `"trimmer"`를 직접
> 쓰고 주석으로 근거를 남긴다(룰 변경 시 한 곳만 손보면 됨).

### 3.4 프론트 — `/picks`(`RecommendSummary`)만 수정

- `ProductPicks`에 선택적 prop 추가:
  - 카드별 대안을 받는 형태로 확장. 한 "픽"(기본 제품)마다 그 아래 **"다른 옵션 보기 ▾"** 토글을
    두고, 누르면 해당 픽의 대안 목록을 인라인으로 펼친다(접기 ▴ 가능). 대안이 0개면 토글 미표시.
  - 대안 카드도 동일한 `PickRow`(가격/판매처/edu_note/구매 링크 + `link_clicked` 적재) 재사용.
- `RecommendSummary`:
  - 피부: `skinPicks()`를 픽+대안 쌍으로 확장 — recommend 단계의 `product_primary`(없으면 alt)를
    기본으로, 대안 = `[product_alt, ...rest]` 중 기본과 다른 것들.
  - 눈썹: 기본 = `eyebrow_products`, 대안 = `eyebrow_alternatives`.
- `AxisResults`, `SkinPlanView`, 결과 스크린들은 **무변경**.

### 3.5 API 타입(`api.ts`)

- `ScanResponse`에 `eyebrow_alternatives?: ProductCard[]` 추가(optional — 구 응답/비-face 스캔 호환).
- `SkinStep`은 이미 `rest`가 있으므로 변경 없음.

## 4. 데이터 흐름

```
[엑셀 6개 카테고리 시트] --seed_catalog.load_catalog--> [products 테이블 (T1/T2/T3, axis/tier/score100)]
                                                              |
POST /api/scan (face-visible)                                 |
  ├─ 피부:  map_skin_steps(STUB) --steps--> _skin_step_payload
  │           └─ _resolve_tiered_products("skin", cat) -> primary/alt/rest  (응답 skin.steps[].rest)
  └─ 눈썹:  rank_products(eyebrow) -> eyebrow_products (결과화면 기본, 현행)
            _resolve_tiered_products("eyebrow","trimmer") -> eyebrow_alternatives (신규, 기본 id 제외)
                                                              |
프론트 /result : eyebrow_products / skin primary 만 표시 (무변경)
프론트 /picks  : 각 픽 + "다른 옵션 보기" 토글 -> alt/rest / eyebrow_alternatives 펼침
```

## 5. 테스트 (TDD)

- **로더(`test_catalog_loader.py` 확장 / 신규)**:
  - 작은 인메모리/픽스처 워크북(또는 실제 시트의 대표 행)으로 헤더 탐지·티어 추출·가격/평점 파싱·
    카테고리 어휘 매핑·graceful skip(깨진 행)·멱등 재실행을 검증.
  - 눈썹 시트 적재 후 `홈플래닛 전동 눈썹 정리기`가 (eyebrow, trimmer, T2)로 들어오는지 회귀.
- **백엔드(`test_product_rank.py`/스캔 테스트 확장)**:
  - `_resolve_tiered_products("eyebrow","trimmer")`가 tier 순 primary/alt/rest를 반환.
  - 스캔 응답 `eyebrow_alternatives`가 기본(eyebrow_products) id를 제외하고, edu_note 없는 행을
    배제하는지.
  - 피부 단계 `rest`가 채워지는지(카테고리에 T2/T3가 있을 때).
  - #5 회귀: 정렬 입력에 ad/sponsor 없음(기존 결정성 테스트 유지).
- **프론트(`RecommendSummary.test.tsx` 확장)**:
  - 대안이 있을 때 "다른 옵션 보기" 토글이 보이고, 클릭 시 대안 카드가 렌더되는지.
  - 대안 0개면 토글 미표시.
  - 기본 픽(피부 primary/눈썹 eyebrow_products) 렌더는 기존대로.

## 6. 비범위 (YAGNI)

- 결과 화면(`/result`) 대안 노출 — 명시적으로 /picks에서만.
- `oil_control` 등 시트에 없는 카테고리 신규 채점.
- 실제 구매 URL 적재(엑셀에 URL 칸이 없음 — 검색 링크 유지).
- 추천 룰 테이블에 tier/대안 가중치 추가 — 정렬은 코드의 tier→score100→name로 충분.
