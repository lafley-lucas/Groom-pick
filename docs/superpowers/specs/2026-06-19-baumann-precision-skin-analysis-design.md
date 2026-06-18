# 피부타입 정밀확인 (64문항 바우만) + 통합 채점 엔진 — 설계

- **날짜:** 2026-06-19
- **상태:** 승인됨 (브레인스토밍 종료, 구현 계획 작성 대기)
- **입력 자료:** `docs/baumann_male_64.json`(64문항 + scoring + routing + types + contract), `docs/CC_handoff_baumann_탭_통합.md`
- **관련 메모/스펙:** [[baumann-quick-report-phase1]], `docs/superpowers/specs/2026-06-16-baumann-quick-report-design.md`, [[unified-survey-pivot]]

---

## 0. 목표

1. 홈 캐러셀에 **"피부타입 정밀확인"** 카드를 추가하고, **64문항 바우만 정밀 테스트 → 피부 유형 리포트**를 제공한다. 사용자가 본인의 4축 피부 타입(별명)을 알게 한다.
2. 기존 `/start` 12문항 빠른 테스트의 **채점을 64문항 표준에 맞춰 재보정**하되, 12문항 구조와 응답 화면·응답 계약은 유지한다.

두 테스트 모두 **하나의 채점 엔진**과 **하나의 추천(routing) 경로**를 공유한다.

## 1. 확정된 결정 (사용자)

| # | 결정 | 값 |
|---|---|---|
| D1 | 이번 범위 | 64문항 정밀탭 신규 + 기존 12문항 **채점 보정** (8문항 교체 아님) |
| D2 | 채점 위치 | **서버** 신규 엔드포인트 (server-authoritative) |
| D3 | 타입 노출 (정밀 리포트) | 별명 + 4축 스펙트럼 크게, `OSPW` 코드는 **보조 칩** |
| D4 | 정밀탭 진입점 | **홈 캐러셀 카드** 추가 (`MENU_COUNT` 3→4). 하단 네비 변경 없음 |
| D5 | 채점 아키텍처 | **A — config 기반 단일 axis_sum 엔진**으로 64·12 모두 채점 |

**미해결/주의:** 핸드오프가 참조하는 정확한 12→64 매핑·분기점 보정 문서(`baumann_단축설문_매핑보정.md` Part 4)는 레포에 없음. 따라서 12문항 재보정은 **64 JSON에서 파생**한다(아래 §4). 별도 보정 스펙이 생기면 그것을 우선 적용한다.

## 2. 범위

**IN**
- 홈 캐러셀 카드 + `/skin-analysis` 라우트(인트로 → 64문항 → 정밀 리포트, 내부 step 상태)
- 백엔드 통합 채점 엔진 `baumann_engine.py` + instrument config 2종
- `POST /api/skin-report-full`(정밀), `GET /api/instrument/baumann_male_64`(문항 조회)
- 기존 `POST /api/skin-report`(12문항) 내부를 통합 엔진으로 재구현 + 재보정 (응답 계약 동결)
- 추천(`baumann_routine.py`) 두 instrument 공유

**OUT (이번 라운드)**
- 사진/Orbo 융합 (Phase 2)
- 신규 SKU/카탈로그 추가, 신규 마이그레이션
- 하단 네비 탭 구조 변경
- 12 vs 64 **통계적** 축 일치율(≥85%) 검증 — 실 베타 데이터(N≥20) 필요, 본 라운드는 구조적 패리티만

## 3. 백엔드 — 통합 엔진 / 엔드포인트 / 영속

### 3.1 instrument config
- `backend/data/instruments/baumann_male_64.json` — 제공된 파일을 **단일 진실 원천**으로 배치(문항, 보기별 1–4 점수, midpoint 40, strength_bands, 16개 types+nickname, `user_facing_tags`, `routing`).
- `backend/data/instruments/baumann_male_12.json` — **신규**. 기존 12문항을 axis_sum으로 재표현(아래 §4).

### 3.2 `baumann_engine.py` (신규)
- `load_instrument(id) -> Instrument` (캐시)
- `score(instrument, answers: list[{question_id, option_id}]) -> ScoreResult`
  - 닫힌 집합 검증(미지의 question/option → 4xx)
  - `axis_sums`(축별 합), `poles`(축별 midpoint 비교), `strengths`(strength_bands 밴드), `type_code`(poles concat), `flags`
- ScoreResult는 instrument별 payload builder가 소비.

### 3.3 엔드포인트
- **`POST /api/skin-report-full`** — body `{instrument_id, answers:[{question_id, option_id}, ...]}`. 응답:
  ```jsonc
  {
    "instrument_id": "baumann_male_64",
    "type_code": "OSPW",
    "nickname": "이체적 다극화 피부",        // JSON types[code].nickname
    "axes": {
      "OD": { "axis_name": "유분 균형", "first_label": "지성", "second_label": "건성",
              "pole": "O", "sum": 58, "strength_band": "strong_first", "strength_label": "매우 강함" },
      "SR": { ... }, "PN": { ... }, "WT": { ... }
    },
    "routing": { "base": "oily_sensitive", "addons": ["aging", "pigment_care"] },
    "effect_tags": ["#기름컷", "#면도독진정"],   // JSON user_facing_tags
    "care_directions": ["…", "…", "…"],          // addons 기반 3–4줄, 성분 과장 금지
    "products": [ { /* SKU, link-out only */ } ],
    "disclaimer": "이 리포트는 시각 인지·관리 방향용이며 의학적 진단을 대체하지 않습니다.",
    "confidence": "high"
  }
  ```
  - 64문항에는 트러블 문항이 없음 → **safety_gate 없음**(none). 면책 문구가 커버.
  - `routing.base/addons`는 **기존 `baumann_routine.py`** 에 4 poles(+flags)를 넣어 산출. `products`도 기존 랭킹 재사용. 정밀 리포트는 **링크아웃만**.
  - `strength_label` 한글 매핑: strong_first→"매우 강함", moderate_first→"뚜렷함", weak→"약함(경계)", moderate_second→"뚜렷함(반대극)", strong_second→"매우 강함(반대극)".
- **`GET /api/instrument/baumann_male_64`** — 문항 렌더용. `{ axes:{축 라벨}, questions:[{id, axis, order, text, options:[{id,label}]}] }`. **점수·routing·types 미노출.**

### 3.4 영속
- 정밀 결과의 `type_code`를 `user.baumann_type`에 스탬프(기존 컬럼 재사용). **신규 마이그레이션 없음.**
- 분석 이벤트(선택): `precision_report_view`{type_code, confidence}. (P0 트래킹 패턴 재사용, PROD+VITE_GA_ID에서만.)

## 4. 12문항 재보정 (라이브 펀널 — 안전 절차)

Approach A를 **라이브 동작의 무단 변경 없이** 달성하기 위한 2단계:

1. **동결 재표현:** `baumann.py`의 *현재* 로직을 `baumann_male_12.json` config로 재표현하여 출력이 **오늘과 바이트 동일**이 되게 한다. 현재 `/api/skin-report` 응답에 대한 **스냅샷 회귀 테스트**로 잠근다.
2. **타겟 보정:** 64 표준이 명백히 어긋나는 지점만 보정한다. 각 보정은 리뷰·테스트로 커버되는 개별 델타.

**계약 동결:** `POST /api/skin-report` 응답 형태(`baumann_type`, `type_name`, `axes`, `concern_bands`, `safety_gate`, `routine`, `confidence`)는 **변경하지 않는다** → `/report` 화면과 GA4 이벤트 무영향. 프론트 `q1..q12` 보기 코드도 동결(매핑은 config 측).

**축 매핑(12문항):**
- q1 → OD(보기 4/3/2/1), q2 → dehydration flag(+미세 OD)
- q3·q4·q5·q6 → SR
- q7 → PN, q8 → PN+WT(광노화)
- q9 → WT
- q10 → safety_gate(축 아님), q11 → shave addon, q12 → 제형 pref(축 아님)

**주의:** OD/PN/WT는 항목 1–2개라 통계적으로 약함(핸드오프 §8). pole 임계는 축별 항목 수에 맞춰 스케일(64의 midpoint 규칙을 축소 항목 집합에 투영). 본 라운드 검증은 구조적 패리티(같은 poles → 같은 SKU)이며, 통계적 일치율은 OUT.

## 5. 프론트엔드

### 5.1 홈 카드
- 히어로(설문+사진 통합 분석) **다음(2번째)** 에 4번째 `MenuCard` 추가.
- kicker "정밀 분석" / title "피부타입 정밀확인" / sub "64문항 · 약 5분 · 내 피부 4축 타입 리포트" / route `/skin-analysis`.
- `MENU_COUNT` 3→4, 캐러셀 dot 자동 반영. 초기엔 **틴트 카드(사진 없음)**, 실제 포토 에셋(`/home/card-analysis.jpg`)은 후속.

### 5.2 `/skin-analysis` (신규 라우트, 단일 컴포넌트 내부 step)
`SkinTypeTest` 패턴 차용 — 응답은 라우터 state에 싣지 않음(#9).
- **intro**: 카피("64문항 정밀 피부 유형 리포트 · 약 5분 · 면도/야외 노출 등 남성 변수 반영") + 시작 버튼. `GET /api/instrument/baumann_male_64`로 문항 로드(로딩 상태).
- **survey**: 64문항 **한 문항/화면**, 축-섹션 진행률("유분 균형 4/16" + 전체 바), 자동 진행, 이전 버튼.
- **report**(인라인): `POST /api/skin-report-full` 결과 렌더.

### 5.3 정밀 리포트 화면 (위→아래)
1. 헤더 "피부 타입 리포트" (※ "진단" 금지)
2. **별명** 크게 + `OSPW` 코드 보조 칩
3. **4축 스펙트럼**(핵심): 축마다 좌/우 pole 라벨 + 마커 위치 + 직접 라벨(약함/뚜렷함/매우 강함). **숫자 점수 헤드라인 금지, 신호등 색 금지.**
4. **핵심 관리 방향**: addons 기반 3–4줄(성분 과장 금지)
5. **효과 태그**: `effect_tags`
6. **추천 제품**: 링크아웃만(직접 결제 없음)
7. **면책 문구**
8. **마이크로 피드백**: 👍/👎 `log_event` 위젯 1개(별도 페이지/모달 금지)
- `ui.tsx` 프리미티브 재사용 + 신규 스펙트럼 컴포넌트. 워밍 크림 토큰만 사용.

## 6. 카피 / 컴플라이언스 (모든 신규 표면)
- "진단" 금지(면책 문구 예외) · 숫자 점수 헤드라인 금지 · 신호등 빨강/초록 금지(브론즈/세이지 + 중립 스펙트럼) · 외모 점수화 금지 · 제품은 링크아웃, 인앱 결제 없음.

## 7. 테스트 / 검증 (화면 단위 CP)
- 백엔드: 엔진 유닛(axis_sum·midpoint·strength_bands·16타입 type_code) / 64 엔드포인트 / **12문항 회귀 스냅샷**(§4 step1 패리티) / routing 패리티(같은 poles→같은 SKU, 12 vs 64).
- 프론트: 서베이 플로우 + 리포트 렌더 테스트 / typecheck·build clean / 기존 스위트 green.
- 온스크린: **CP-1** 홈 카드→64 인트로 · **CP-2** 64 완료→정밀 리포트(별명+코드+스펙트럼, 숫자 헤드라인×/신호등×/"진단"×) · **CP-4** `/report` 불변.

## 8. 배포 순서 / 리스크
- **백엔드 먼저**(신규 엔드포인트 + 재보정 12문항; 마이그 없음) → **프론트**.
- 리스크: §4 step1이 라이브 `/start` 채점 내부를 바꿈 → **회귀 스냅샷이 가드레일**. 현재 출력이 바뀌면 리뷰에서 드러남.
- `.env`가 prod DB를 가리킴 → 검증은 pytest/sqlite만, 로컬 `alembic upgrade` 금지.

## 9. 단위(컴포넌트) 경계
- `baumann_engine.py` — instrument 로드 + 순수 채점(DB 무관, 입력=config+answers, 출력=ScoreResult). 단독 테스트 가능.
- instrument JSON — 데이터. 코드 무변경으로 문항/점수 교체 가능.
- payload builder(64/12) — ScoreResult → 응답. instrument별 분리.
- `baumann_routine.py`(기존) — poles → 제품. 두 경로 공유, 변경 최소.
- 프론트 `/skin-analysis` — 표시·수집만. 채점 권한 없음.
