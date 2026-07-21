# 리커트 v2 + 투트랙 퍼널 개편 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 설문을 리커트 5점 v2 instrument 2종(`baumann_male_64_v2`/`quick_male_12_v2`)으로 전환하고, 사진 트랙을 `PHOTO_ENABLED=false` 플래그로 끄고, `홈 → /test 트랙선택 → 설문 → 공통 타입 리포트 → 링크아웃` 퍼널로 재배선한다.

**Architecture:** 백엔드 우선(엔진 v2 채점 → API 계약 → 마이그레이션 0017), 그다음 프론트(SurveyV2 러너 + 공통 TypeReportView + 플래그 게이트). v1 instrument·엔진·11664 패리티 테스트는 동결. 두 트랙 모두 `/api/skin-report-full`(확장)로 제출하고 **동일한 full-report 페이로드 셰이프**를 받아 공통 템플릿 하나로 렌더한다.

**Tech Stack:** FastAPI + SQLAlchemy/Alembic + pytest(backend), Vite + React + react-router v6 + vitest(frontend).

## Global Constraints (핸드오프 불변)

- v1 instrument/엔진 로직 수정 금지. `test_baumann_12_poles_match_legacy_exhaustive` 계속 통과.
- 1~5 raw value 그대로 저장·합산(꼼수 금지 F-2). 역채점(6-value)은 서버 전용.
- context+statement+anchors 3요소 전부 렌더(F-3). 맨 숫자 척도 금지.
- "진단" 카피 금지(부인 문구 예외) / 숫자 점수 헤드라인 금지 / 신호등 색 금지 / 링크아웃 온리.
- 사진 코드 삭제 금지 — `PHOTO_ENABLED=false` 스위치만(F-6). Gemini 경로 완전 차단.
- 64v2 마지막에 트러블 게이트 선지형 1문항(채점 미포함, F-7). severe → 두 트랙 모두 추천 차단.
- 브랜드 골드 `#C9A86A`(=--nl-accent 계열) 선택 상태.
- 라우팅 단일화: 12v2/64v2/v1 동일 pole → 동일 슬롯/SKU (`resolve_base_slots` 재사용, 이원화 금지).
- 커밋은 의도한 경로만 스테이징(블랭킷 `git add -A` 금지).

## 사전 확정 사항 (정찰 결과 반영)

- `/r/{...}` 리다이렉트는 **존재하지 않음** → CP-8은 `POST /api/product-action`에 `instrument_id` 추가로 구현(마이그 0017). `session_id` 신설은 스코프 아웃, [CC→MJ] 보고.
- `skin_profile` 테이블 없음 → `users.baumann_source` 컬럼(String(16), nullable)으로 §6 source 기록.
- v2 JSON의 types 별명은 리네이밍 이전 초안 → **v1 라이브 별명+result_copy를 병합**해서 배치([CC→MJ] 보고).
- v1 제출 경로(POST /api/skin-report, 64 v1)는 서버에선 유지(구버전 클라 호환), 프론트 진입점만 전부 제거 = 소프트 클로즈.
- categorical 답안은 option 점수 노출 대신 `option_id`로 전송(채점 서버 권위 유지 — 핸드오프 A-2보다 invariant 우선).

---

### Task 1: v2 instrument JSON 2종 배치 (스크립트 생성)

**Files:**
- Create: `backend/scripts/build_v2_instruments.py` (일회성 빌드 스크립트, 재실행 가능)
- Create: `backend/data/instruments/baumann_male_64_v2.json`
- Create: `backend/data/instruments/quick_male_12_v2.json`

64v2 = `docs/baumann_male_64_v2.json` 기반 + ① types를 v1(`baumann_male_64.json`)의 nickname/result_copy로 병합(poles는 v2 유지) ② 질문 배열을 라운드로빈 인터리브(OD_01,SR_01,PN_01,WT_01,OD_02,…)로 재배열 ③ 말미에 게이트 문항 추가:

```json
{ "id": "GATE_TROUBLE", "format": "categorical", "order": 65,
  "text": "지금 얼굴에 올라온 트러블은 어느 정도인가요?",
  "note": "안전 게이트 전용 — 채점 미포함(F-7)",
  "options": [
    { "id": "none", "label": "없음 / 거의 없음" },
    { "id": "mild", "label": "좁쌀 몇 개 정도" },
    { "id": "severe", "label": "넓게 붉고 붓거나 곪고 아픔" } ] }
```
(axis 없음·score 없음 → 엔진이 비채점 검증만 하도록 v2 엔진에서 처리)

12v2 = 신규 작성: q1/q2/q9/q10/q11/q12 categorical(라벨은 `baumannQuestions.ts` 현행 카피, q9 score만 u20=1/30s=2/40s=4/50p=5로 재배치), q3~q8 likert5(context/statement/anchors는 핸드오프 §A-3 표 그대로). axes: OD(q1: whole_oily=4,tzone_only=4,neutral=3,dry=1, midpoint 2 — v1 로직 동일), SR(q3..q6 합 4~20, midpoint 12), PN(q7+q8, midpoint 6), WT(q8+q9, midpoint 6, q8은 axis ["PN","WT"]). scoring.scale_labels 포함. types/routing.user_facing_tags는 64 v1에서 복사(공통 별명·태그).

- [ ] 스크립트 작성 → 실행 → 산출 JSON 검증(64+1문항, 축 셔플에 같은 축 3연속 없음, GATE 마지막, 별명=v1)
- [ ] pytest 아직 없음 — Task 2 테스트에서 커버

### Task 2: 엔진 `score_v2` (TDD)

**Files:**
- Modify: `backend/app/services/baumann_engine.py` (score_v2 추가 — 기존 score/함수 불변)
- Test: `backend/tests/test_baumann_v2.py`

**Interfaces (Produces):**
```python
@dataclass(frozen=True)
class ScoreResultV2:
    axis_sums: dict; poles: dict; strengths: dict; type_code: str
    quality_flags: tuple[str, ...]   # ("straight_lining", "speeding") 부분집합
    gate: str                        # GATE_TROUBLE option_id 또는 "none"

def score_v2(instrument: dict, answers: list[dict], *, duration_sec: float | None = None) -> ScoreResultV2
# answers: [{question_id, value: int|None, option_id: str|None}]
# likert5 → value 1..5 필수(reverse=true면 6-value로 반전 후 합산)
# categorical → option_id 필수(score 없으면 비채점), GATE_TROUBLE의 option_id → gate
# straight_lining: likert raw 표준편차 < 0.5, speeding: duration_sec < 90 (문항 수 ≥ 32일 때만)
```

- [ ] CP-5 테스트: 64v2 전부 5 → OD=76·전부 1 → OD=20 (OD_15 반전), WT_13 반전 확인
- [ ] CP-6 테스트: SR 합 47→R, 48→S, 둘 다 weak(42~55) 밴드
- [ ] 품질 테스트: 전부 3 → straight_lining, duration 80s → speeding, 120s+분산 → 플래그 없음
- [ ] 검증 실패 테스트: 누락 문항/범위 밖 value/미지 question_id → ValueError
- [ ] 구현 → 테스트 통과 → 커밋

### Task 3: 퀵 v2 프로파일 빌더 (TDD)

**Files:**
- Create: `backend/app/services/baumann_quick_v2.py`
- Test: `backend/tests/test_baumann_v2.py` (계속)

**Interfaces (Produces):**
```python
def score_quick_v2(answers: list[dict], *, duration_sec: float | None = None) -> tuple[BaumannProfile, dict[str, str]]
# 반환: (기존 BaumannProfile 재사용 — _skin_report_payload/_routine_payload 호환), strengths dict
# poles/type_code는 score_v2(load_instrument("quick_male_12_v2")) 권위
# flags: combination=q1==tzone_only, dehydration=q2==yes; safety_gate=q10
# strengths(스펙트럼용): OD: neutral→weak, else moderate_first/second
#   SR: 11<=합<=13→weak; PN/WT: 5<=합<=7→weak; else moderate_first/second
# confidence: quality_flags 있거나 q1 neutral 또는 SR 경계 → low, else med
# concern_vector: sebum/hydration/trouble 기존 맵, pigment=(PN합-2)*12.5, wrinkle=(WT합-2)*12.5,
#   redness=(q4-1)*25, tone=(q7-1)*25, subtype=argmax(q3,q4,q5) 값(<=2 전부면 None)
# legacy_sensitive_flag: SR합>=15 strong / >=8 mild / else none (설계값, 베타 보정)
```

- [ ] 테스트: q1 4갈래 OD, SR 12/11 경계, PN 6/5, WT(q8+q9) 6/5, q9 새 w점수, severe 게이트, combo/수부지 플래그, 전부 3 → S pole + confidence low(CP-10)
- [ ] CP-7 테스트: 동일 pole 조합 12v2 vs 64v2 → `resolve_base_slots` 동일 + effect_tags 동일
- [ ] 구현 → 통과 → 커밋

### Task 4: API 확장 + 마이그레이션 0017 + PHOTO_ENABLED(백엔드)

**Files:**
- Modify: `backend/app/main.py` — FullReportRequest 확장(instrument_id Literal 3종 + V2Answer + meta), submit_skin_report_full 분기, get_instrument 직렬화(format/context/statement/anchors/scale_labels, text 폴백, options 부재 허용), ProductActionRequest.instrument_id, POST /api/report-feedback 신설, /api/scan 플래그 게이트
- Modify: `backend/app/config.py` — `photo_enabled: bool = False`
- Modify: `backend/app/models/product_action.py` — instrument_id 컬럼; `backend/app/models/user.py` — baumann_source 컬럼
- Modify: `backend/app/services/baumann_full_payload.py` — build_full_report에 `confidence="high"`, `safety_gate="none"`, `estimate=False` 파라미터(기본값으로 하위호환)
- Modify: `backend/app/services/slot_routine.py` — dehydrated v2 유도(`derive_dehydrated_64`의 v2 대응) 확인/추가
- Create: `backend/migrations/versions/0017_v2_source_tracking.py` (users.baumann_source String(16) nullable, user_product_actions.instrument_id String(32) nullable)
- Modify: `backend/tests/conftest.py` — `PHOTO_ENABLED=true` setdefault(스캔 테스트 보존)
- Test: `backend/tests/test_baumann_v2_api.py`

동작: 64v2 → score_v2 + gate → severe면 products 생략·safety_gate=severe; quick_v2 → score_quick_v2 → **full-report 셰이프**(estimate=true, 퀵 전용 flags 포함) + users.skin_type_self_report/sensitive_flag 유지 기록; 둘 다 user.baumann_source 기록(`precision_v2`/`quick_v2`) + analytics `baumann_report_v2`. product-action은 instrument_id 닫힌 집합 검증 후 적재.

- [ ] 테스트: v2 제출 e2e(퀵/정밀), gate severe → products 빈 배열, instrument GET에 score 필드 미노출 + 3요소 노출 + GATE 마지막 + 같은 축 3연속 없음, /api/scan 503(photo_disabled), product-action instrument_id 적재, v1 경로 회귀 없음
- [ ] `alembic upgrade head` 로컬 sqlite 검증 → 커밋

### Task 5: 프론트 — api.ts 타입 + LikertScale + SurveyV2 + TrackSelect + 라우트

**Files:**
- Modify: `frontend/src/api.ts` — InstrumentQuestion에 format?/context?/statement?/anchors?, Instrument.scale_labels?, V2Answer, postSkinReportV2(instrumentId, answers, durationSec), SkinReportFull에 estimate?/safety_gate/confidence
- Create: `frontend/src/screens/LikertScale.tsx` — {context, statement, anchors, value?, onSelect(1..5)}: 3요소 렌더, 5개 원형 버튼(선택=--nl-accent), 1/5 아래 공통 라벨, 앵커 힌트
- Create: `frontend/src/screens/TrackSelect.tsx` — 라우트 /test, ChoiceCard 2장("간단 체크 · 12문항 · 약 1분" → /test/quick, "정밀 리포트 · 64문항 · 약 5분" → /test/precision), 사진 카피 0
- Create: `frontend/src/screens/SurveyV2.tsx` — {track: "quick"|"precision"} → instrument quick_male_12_v2/baumann_male_64_v2 페치, phase 머신(intro 없음: 바로 loading→survey), 시각 진행바(role=progressbar, gold fill) + N/M, 이전 버튼, likert5→LikertScale(탭=선택+자동 다음)/categorical→버튼 스택, duration 타이머, 제출 → TypeReportView 렌더 + sessionStorage `gp_type_report` 스태시
- Modify: `frontend/src/App.tsx` — /test, /test/quick, /test/precision 추가; /start·/skin-analysis → `<Navigate to="/test" .../>`(v1 진입 소프트 클로즈)
- Test: `frontend/src/screens/LikertScale.test.tsx`, `SurveyV2.test.tsx`, `TrackSelect.test.tsx`

- [ ] 테스트(3요소 렌더/자동 진행/이전/payload 셰이프: likert=value·categorical=option_id/트랙 카드) → 구현 → vitest 통과 → 커밋

### Task 6: 프론트 — 공통 TypeReportView + 트래킹

**Files:**
- Create: `frontend/src/screens/TypeReportView.tsx` — {report, track}: "피부 타입 리포트" 헤더, 별명+코드 칩, 추정 배지(quick), AxisSpectrum×4(12v2 합성 strengths 사용), weak 축 "경계" 라벨(기존 _STRENGTH_LABEL 재사용), 핵심 관리 방향(care_directions), effect_tags 칩, severe → 제품 대신 피부과 권유 카드, ProductPicks(instrumentId 전달), quick CTA "정밀 리포트로 확정하기"(경계 축 있으면 강조 카피), confidence=low → "경계 타입 — 정밀 테스트를 권장해요" Notice, 부인 문구, ReportFeedback(👍/👎 → POST /api/report-feedback + GA)
- Create: `frontend/src/screens/ReportFeedback.tsx`
- Modify: `frontend/src/screens/ProductPicks.tsx` — instrumentId? prop → postProductAction에 전달
- Modify: `frontend/src/api.ts` — postProductAction에 instrumentId?, postReportFeedback
- Test: `frontend/src/screens/TypeReportView.test.tsx` — 추정 배지/CTA/부인 문구/"진단" 부재/숫자 헤드라인 부재/severe 카드

- [ ] 테스트 → 구현 → 통과 → 커밋

### Task 7: 프론트 — PHOTO_ENABLED 게이트 + 홈 재배선

**Files:**
- Create: `frontend/src/config/photo.ts` — `export const PHOTO_ENABLED = import.meta.env.VITE_PHOTO_ENABLED === "true"`
- Modify: `frontend/src/App.tsx` — /trouble,/capture,/analyzing,/result,/scan-error,/intake/:axis를 플래그 off 시 `<Navigate to="/test"/>`
- Modify: `frontend/src/screens/Home.tsx` — 헤드라인·히어로 카드 플래그 분기(off: "설문으로 3분이면 끝" + /test 단일 진입, 정밀 카드 → /test/precision), PickupCard go('/capture') 게이트
- Modify: `frontend/src/screens/IntakeSurvey.tsx` — preloadFaceLandmarker 플래그 가드(레거시 안전)
- Modify: `frontend/src/screens/SkinReport.tsx` — CTA 플래그 분기(off: /test/precision 안내)
- Modify: `frontend/src/screens/Quest.tsx`, `GuideView.tsx`, `SkinTypeTest.tsx` — /capture CTA 조건부(off: 숨김 또는 /test 안내)
- Modify: `frontend/vite.config.ts` test.env에 VITE_PHOTO_ENABLED:'' 핀, `frontend/.env.example`에 VITE_PHOTO_ENABLED + VITE_API_BASE_URL 문서화
- Test: `frontend/src/config/photoGate.test.tsx` — off일 때 /capture → TrackSelect 렌더, Home에 사진 카피 부재

- [ ] 테스트 → 구현 → 통과 → 커밋

### Task 8: 전체 검증 + CP 스윕 + 리뷰

- [ ] backend: `.venv\Scripts\python.exe -m pytest -q` 전체 green (11664 패리티 포함)
- [ ] frontend: `npm run test` + `npm run typecheck` + `npm run build` green
- [ ] CP-1~CP-10 코드 레벨 스윕(CP-9는 배포 후 항목 → 보고서에 이관)
- [ ] 워크플로 적대 리뷰 → 파인딩 수정 → 최종 커밋

## Self-Review 결과

- 핸드오프 §3(A-1/A-2/A-3)=Task 1/2/3/5, §4(B-1~B-4)=Task 4/5/6/7, §5=Task 2/4, §6=Task 4(baumann_source), §8 CP=Task 2/3/4/6/7/8 테스트에 매핑 — 커버 확인.
- CP-9(배포 후 24h Gemini 0건)와 §10-6(베타 일치율)은 코드로 검증 불가 → 최종 보고서 후속 항목.
- 타입 일관성: ScoreResultV2/score_quick_v2/BaumannProfile 시그니처 Task 2·3·4에서 동일 명칭 사용 확인.
