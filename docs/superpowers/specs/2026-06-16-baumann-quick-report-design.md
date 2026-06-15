# 바우만 빠른 진단 리포트 (Phase 1) — 설계

- 날짜: 2026-06-16
- 범위: 프론트(설문 14문항 + 리포트 화면) + 백엔드(바우만 채점 + concern_vector 추천 + 엔드포인트 1 + 컬럼 1 + 마이그 1).
- 결정 출처: 핸드오프 `docs/groompick_phase1_handoff 바우만 테스트, 정교화 시작.md` + 본 브레인스토밍 합의.
- 구현+커밋까지. prod 배포는 사용자 확인 후.

## 배경 / 방향 합의

핸드오프 문서는 0615 사진-우선 전환 *이전*에 쓰였다. 합의된 조정:

1. **방향**: 기존 5문항 인테이크 설문(IntakeSurvey)을 **바우만 14문항으로 교체**하되,
   퍼널의 끝은 여전히 셀피(/capture). 설문 리포트는 사진 전 **미리보기**이고 사진이 정밀화한다
   (§3 불변식 "모든 길은 결국 사진으로" 유지).
2. **백엔드 영속**: 가볍게 — `users`에 컬럼 1개(`baumann_type`)만 추가. 전용 테이블
   (`survey_response`/`skin_profile`)·concern_vector 영속은 Phase 2로 미룸(YAGNI).
3. **추천 루틴**: concern_vector 랭킹을 신규 구축하되, 카탈로그에 concern 속성 컬럼이 없으므로
   "적합도"는 **카테고리 라우팅 + 이름-키워드 부스트**(기존 `type_boost`와 동일 패턴)로 근사.
   제품 데이터 고도화는 사용자가 나중에 직접 → 그래서 적합도는 **교체 가능한 seam**으로 설계.
4. **디자인**: 핸드오프 §9 다크 토큰은 무시. 현재 웜 크림 라이트 테마(`tokens.css`)와
   `ui.tsx` 프리미티브를 그대로 재사용. "AI 느낌 안 나게, 현재 테마 유지"(사용자 지시).

핸드오프 §0·§7 안전/카피 계약은 유지: "진단" 단어 0(→"리포트/체크"), 효능 단정 0,
빨강 금지, `severe` → 제품추천 차단 + 피부과 권유.

## 코드 확인된 현재 사실

- 설문은 경량: `POST /api/skin-type`가 3문항(q1 A~D / q2·q3 A~C)을 결정론 판정 →
  `(skin_type, sensitive_flag)` + 무사진 루틴. `judge_skin_type`(services/skin_type.py)이 권위.
  영속은 `users.skin_type_self_report` / `users.sensitive_flag` 2컬럼.
- 그루밍(brow/hair) 2문항은 **프론트 전용**(sessionStorage `gp_grooming`) — 제품 점수 불변,
  결과화면 `GroomingRecap` 신뢰 한줄만 구동. → **유지**(총 14문항).
- 추천 엔진: `categories_for(axis, band, observations)`(recommendation.py, JSON 규칙) →
  `rank_products`(product_rank.py, 카테고리별 `(is_starter, rating, name)` 정렬, 2개 캡).
  스캔(셀피)에 묶임. 스캔 제품정렬은 `type_boost`(이름 키워드)로 설문 타입 가중.
- **카탈로그(Product)에 concern 속성 컬럼 없음**: name/axis/category/tier/price_krw/rating/
  score100/is_starter/edu_note만. 핸드오프가 말하는 "안전성35/검증25/가격20/적합도15" 4-가중
  스코어러는 **현 엔진에 없다**(구 newlook 스프레드시트 유물). 실제 정렬은 `(type_boost, tier, score100, name)`.

## 흐름

```
홈(통합분석 히어로) → /start [14문항] → /report (바우만 리포트=미리보기)
   → [CTA: 사진으로 정밀화] → /trouble → /capture → /analyzing → /result(사진 정밀화) → /picks
```

- `/report`가 새 미리보기 화면. `safety_gate=severe`면 피부과 권유 카드만, 루틴/제품 숨김,
  사진 CTA는 "그래도 찍어볼래" 보조로 강등(차단은 아님 — 흐름 graceful).
- 레거시 `/skin-type` 단독 라우트(3문항 `SkinTypeTest`)·`/api/skin-type`은 **불변**
  (SEO·딥링크·기존 테스트 보존). 바우만은 별도 엔드포인트.

## 문항 — 14개 (바우만 12 + 그루밍 2)

핸드오프 §2의 q1~q12를 현재 closed-set 코드 스타일로 이식 + 기존 grooming brow/hair 2문항.
한 화면 한 문항·탭 자동진행·진행바 `n/14`. 모든 보기는 enum 닫힌 집합(서버 요청과 1:1).

신규 `frontend/src/survey/baumannQuestions.ts` (단일 출처):

| id | axis | 보기(코드) | 채점 키 |
|---|---|---|---|
| q1 | oil_dry | whole_oily/tzone_only/neutral/dry | od + combination flag |
| q2 | flag | yes/no/unsure | dehydration flag |
| q3 | sensitivity | often/some/none | s(+subtype folliculitis) |
| q4 | sensitivity | often/some/none | s(+subtype redness) |
| q5 | sensitivity | often/some/none | s(+subtype sting_allergic) |
| q6 | sensitivity | yes/some/none | s |
| q7 | pigment | long/some/short | p |
| q8 | pigment+aging | yes/mid/indoor | p,w |
| q9 | aging | u20/30s/40s/50p | w |
| q10 | safety | none/mild/severe | safety_gate |
| q11 | grooming | electric/wet/none | shave_method |
| q12 | texture | no_sticky/any/rich | texture_pref |
| q13(brow) | grooming | can/novice | (프론트 GroomingRecap) |
| q14(hair) | grooming | full/some/minimal | (프론트 GroomingRecap) |

문항 1~12 답은 백엔드로(`BaumannRequest`), 13~14는 기존대로 `setGrooming` 세션 저장.
비진단 고정 문구(`Notice`) 유지.

## 채점 — `backend/app/services/baumann.py` (신규, 결정론)

핸드오프 §3 의사코드 그대로. 입력 q1~q12(닫힌 집합, 위반 시 ValueError) → 산출:

- `baumann_type`: 4글자 (O/D, S/R, P/N, W/T). O/D는 q1 카테고리 직결(neutral→기본 O·신뢰 low).
- `axes`: 축별 `{pole, score, confidence, subtype_hint?}`.
- `flags`: `{combination, dehydration}`.
- `safety_gate`: q10 직결 (none|mild|severe).
- `concern_vector`: 10dim 0-100 (sebum/hydration/pores/texture/pigment/redness/wrinkle/
  trouble/dark_circle/tone) — 핸드오프 §6 추정 출처. Phase 2 사진이 덮어쓸 구조.
- `overall_confidence`: low|med|high (모순·저신뢰면 low).
- 파생: `(skin_type_4, sensitive_flag)` — 기존 2컬럼 호환용 매핑
  (O/D→oily/dry, combination flag→combination, neutral→normal; S점수→none/mild/strong).

임계값·가중치는 전부 "설계값" 주석(데이터 모이면 보정). 2차 LLM 금지.

## 추천 루틴 — concern_vector 랭킹

`backend/app/services/baumann_routine.py` (신규):

1. `resolve_routine(type, gate, flags) -> {base, addons[]}` (§4):
   - severe → `{base: "SAFE_DERM", addons: []}` (제품 차단).
   - base: (O/D, S/R) 4종. addon: W→aging, P→pigment_care, combination→zone_split,
     dehydration→hydration_boost.
2. base+addon → 필요 카테고리 집합(결정론 매핑, JSON 또는 상수 테이블).
3. 카테고리별 제품 정렬 = 기존 `(tier, score100, name)` + **concern_vector 적합도 부스트**.
   - 적합도 = `concern_keyword_boost(name, category, concern_vector)`:
     concern_vector 상위 dim → 키워드 집합 → 제품명 substring 매칭(+점). `type_boost`와 동일 패턴.
   - **seam**: 이 함수는 명시적 단일 진입점. 사용자가 나중에 Product에 concern 속성 컬럼을
     추가하면 이 함수만 교체(이름-키워드 → 속성 매칭)하면 됨. 시그니처/주석에 명시.
   - ⚠️ 한계(정직): 현재는 카테고리 라우팅 + 이름 키워드 근사. 학습된 per-product fit 아님.
4. `pigment_care` addon 카피: 자외선 차단·저자극만. "미백/잡티 차단" 금지(§4·§7).

루틴 응답: base/addon + AM/PM 단계 + 카테고리별 추천 1 + edu_note.

## 백엔드 영속 / 엔드포인트

- 신규 `POST /api/skin-report` (`BaumannRequest`: q1~q12 닫힌 집합):
  채점 → 루틴/제품 계산 → 전체 리포트 응답(요청 시 계산, 영속 X).
  부수효과: `users.baumann_type` + 파생 `skin_type_self_report`/`sensitive_flag` upsert
  (→ 이후 셀피 스캔 제품정렬·"타입 확인" 칩이 그대로 작동). `log_event`로 코드만 관측(PII 0).
- 마이그레이션 1개: `users.baumann_type VARCHAR(4) NULL`.
- `GET /api/skin-report`(선택): 저장된 baumann_type 재조회(MBTI 모먼트). read-only.
- `survey_response`/`skin_profile` 테이블·concern_vector 영속: **Phase 2**.

## 리포트 화면 — `frontend/src/screens/SkinReport.tsx` (신규, `/report`)

순서(핸드오프 §5):
1. **타입 히어로**: 4글자 크게(letter-spacing) + 친근한 이름(예 "면도날 예민형") + 신뢰도 칩.
2. **컨셉 밴드**: 유분/수분/민감/색소/주름 등 가로 바 + 상태 칩(양호/보통/주의). 빨강 금지
   (브론즈/세이지). **"답변 기반(측정 아님)" 1줄 명시**.
3. **추천 루틴**: base+addon → AM/PM 단계 + 카테고리별 추천 1 + edu_note("왜 골랐나").
4. **사진 정밀화 CTA** → /trouble. conf=low면 "사진 찍으면 더 정확" 넛지로 CTA 강화.
- severe: 1·4만, 2·3 자리에 피부과 권유 카드.
- `ui.tsx`(Screen/Kicker/Head/Body/Notice) + `--nl-*` 토큰 + 기존 밴드색 재사용.
  이모지 금지, 아이콘은 기존 앱 컨벤션. `nl-screen-in`/`nl-stagger` 진입 모션 사용.

## API 계약 (프론트 `api.ts`)

```ts
interface BaumannAnswers { q1..q12: <closed-set codes> }
interface SkinReport {
  baumann_type: string;            // "OSPW"
  type_name: string;               // 친근한 이름
  axes: Record<string, {pole:string; score:number; confidence:string; subtype_hint?:string}>;
  flags: { combination: boolean; dehydration: boolean };
  safety_gate: "none"|"mild"|"severe";
  concern_bands: { dim: string; level: "good"|"normal"|"watch"; score: number }[];
  routine: { base: string; addons: string[];
             steps: { time:"am"|"pm"; category:string; product?: ProductCard; edu_note?:string }[] };
  confidence: "low"|"med"|"high";
}
postSkinReport(a: BaumannAnswers): Promise<SkinReport>;
```

## 데이터 흐름 / 프라이버시

- q1~q12 보기 코드만 서버로(이미지/자유텍스트/PII 0). 그루밍은 sessionStorage.
- baumann_type + 파생 2값만 영속(닫힌 집합). 관측 로그는 코드만.

## 에러 / 엣지

- `postSkinReport` 실패: 리포트 못 그림 → "사진으로 바로 가기" 폴백(흐름 유지, graceful).
- 직접 진입/새로고침으로 답 없음: /start로 리다이렉트.
- 미지/손상 코드: 422(서버) / 보기 클릭만 허용(프론트, 자유입력 없음).
- severe: 제품 0이어도 화면 정상(피부과 카드).

## 테스트

- `test_baumann.py`: 대표 타입 채점, 축 임계 경계, severe 게이트, concern_vector 범위(0-100),
  파생 4-type 매핑, 닫힌 집합 위반 ValueError.
- `test_baumann_routine.py`: resolve_routine 16타입 커버, severe→SAFE_DERM,
  적합도 부스트 결정론(같은 입력=같은 순서), pigment_care 카피 가드.
- 엔드포인트: `/api/skin-report` 200 + baumann_type 4글자 + 파생값 upsert 확인.
- 프론트: 14문항 진행, q10 severe→피부과 카드, 리포트 렌더, CTA→/trouble,
  실패 시 폴백. 기존 스위트 전체 통과(`SkinTypeTest`·`/skin-type` 회귀 0).

## 비범위 (YAGNI)

- `survey_response`/`skin_profile` 전용 테이블, concern_vector 영속.
- Phase 2 사진 융합(함수 시그니처 seam만 — `w_survey/w_photo` 가중 미구현).
- Product concern 속성 컬럼(사용자가 나중에 고도화 → 적합도 함수만 교체).
- 레거시 standalone(`/skin-type`) 교체/삭제.
- 실제 번들/최저가 체크아웃(기존 BundleCta 그대로).
