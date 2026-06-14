# 설문+사진 통합 분석 + PB 번들 CTA — 설계

- 날짜: 2026-06-15
- 범위: 프론트엔드 전용 (백엔드/마이그레이션 없음). 구현+커밋, prod 배포는 사용자 확인 후.
- 결정 출처: 사용자 방향 전환 요구 + 브레인스토밍 합의.

## 배경 / 동기

서비스 방향을 "사진 분석 / 피부타입 설문"을 따로 고르는 구조에서, **설문 → 사진 → 통합 추천**의
단일 퍼널로 전환한다. 목표는 (1) 진입 단순화, (2) 설문으로 분석 정확성·신뢰도 보강,
(3) PB 상품 수요를 측정하는 "한번에 집으로(최저가)" CTA로 구매 마찰 제거 실험.

핵심 사실(코드 확인):
- `postScan`은 face-visible 스캔에서 **눈썹+피부 두 축을 동시에** 반환한다 → 축 선택 불필요.
- 피부타입 **라벨**(건성/지성/복합성/중성)은 `postScan`에 없고 `postSkinType`에만 있다 →
  설문 3문항을 유지할 실질적 이유(결과의 "타입 확인" 칩).
- `/trouble` 자가보고(`trouble_self_report`)는 백엔드 피부 플랜에 실제 반영된다 → 흐름 유지.

## 새 흐름

```
홈(통합분석 히어로) → /start [설문 5문항] → /trouble → /capture → /analyzing
   → /result(눈썹+피부 동시) → /picks(추천 + 한번에 집으로 CTA)
```

축 선택(IntakeStart) / 입구 선택(IntakeChoice)은 메인 흐름에서 제외. 컴포넌트 파일과
`/intake/:axis` 라우트는 보존(테스트·딥링크), 홈/`/start` 참조만 교체.

## 컴포넌트 / 모듈

### `src/survey/skinQuestions.ts` (신규, 공유)
- `SkinTypeTest.tsx`에 있던 `QUESTIONS`(3문항)와 `TYPE_CARD`, `STEP_NAME`, `TIME_LABEL`를
  추출해 단일 출처로. `SkinTypeTest`와 `IntakeSurvey` 양쪽에서 import(중복 제거).

### `src/survey/grooming.ts` (신규)
- 타입:
  - `BrowSkill = "can" | "novice"` (Q4)
  - `HairScope = "full" | "some" | "minimal"` (Q5)
  - `GroomingAnswers = { brow: BrowSkill; hair: HairScope }`
  - `GroomingLevel = "beginner" | "intermediate" | "advanced"`
- 저장: sessionStorage(키 `gp_grooming`) + 메모리. `getGrooming()/setGrooming()/clearGrooming()`.
- `deriveLevel(a)`:
  - `hair === "full"` → advanced
  - `brow === "novice" && hair === "minimal"` → beginner
  - else → intermediate
- 결과 화면용 카피 헬퍼 `groomingResultLine(level, brow)`(단정·진단 톤 0, 반말, #4/#8 준수).

### `src/screens/IntakeSurvey.tsx` (신규, `/start`)
- 한 화면 한 문항·탭 자동 진행, 진행표시 `n/5`.
  - 1~3: 피부타입(skinQuestions의 QUESTIONS) — 답은 `SkinTypeAnswers`.
  - 4~5: 그루밍 난이도 — 답은 `GroomingAnswers`.
- 완료 시:
  - `setGrooming(groomAnswers)` (session 저장)
  - 백그라운드 `postSkinType(skinAnswers)` (비차단) → 성공 시 타입 라벨을 session에 저장
    (`gp_skintype_label`), 실패는 무시(결과 칩만 생략 — graceful).
  - `nav("/trouble")` (이후 기존 흐름: /trouble → /capture → /result)
- 비진단 고정 문구(Notice) 유지(#8).

### `src/ga.ts` (수정)
- 범용 `trackEvent(name: string, params?: Record<string, unknown>)` 추가
  (기존 `trackPageview`와 동일한 ENABLED 가드/ no-op 폴백).

### `src/screens/BundleCta.tsx` (신규)
- props: `products: ProductCard[]`, `axisMix: string`.
- 강조(accent) 버튼 "🛒 한번에 집으로 · 최저가로 자동 담기".
- 클릭:
  - `trackEvent("bundle_intent", { count, axis_mix })`
  - sessionStorage 플래그(`gp_bundle_intent`)로 "신청됨 ✓" 상태 전환
  - 인라인 확인 카피(사전신청/준비중, 정직): "곧 추천템을 한 번에 최저가로 보내주는 기능을
    준비 중이야. 관심 등록해뒀어 — 가장 먼저 알려줄게." (이메일·결제 없음)

### `src/screens/RecommendSummary.tsx` (수정)
- 제품 리스트 하단(‘홈으로 돌아가기’ 위)에 `BundleCta` 노출. 추천이 하나도 없으면 미노출.
- `axisMix`는 skin/eyebrow 존재 여부로 조립.

### 결과 화면 개인화 (수정: `ResultFirst.tsx` + 소형 컴포넌트)
- 피부타입 확인 칩: session의 `gp_skintype_label`이 있으면 "피부타입 — {라벨}에 가까워".
- 그루밍 맞춤 한 줄: session 그루밍 답이 있으면 `groomingResultLine`.
- 제품 점수/추천 로직은 **변경하지 않음**(백엔드 불변). "물어본 걸 반영" 신뢰 레버만.

### `src/screens/Home.tsx` (수정)
- 카드 2개(사진 분석 + 피부타입)를 단일 히어로로 통합:
  "AI 통합 분석 / 설문 + 사진 한 장으로 눈썹·피부 한 번에" → `/start`.
- `MENU_COUNT` 4 → 3 (통합분석 / 퀘스트 / 루틴).
- `/skin-type` 단독 라우트는 유지(SEO·딥링크), 홈 카드에서만 제거.

### `src/App.tsx` (수정)
- `/start` 라우트 element를 `IntakeSurvey`로 교체. `IntakeStart` import 제거.
- `/intake/:axis`, `/skin-type` 라우트는 유지.

## 데이터 흐름 / 프라이버시

- 그루밍·피부타입 라벨은 sessionStorage에 저장(이미지·PII 0, #9/A5 무관). 세션 종료 시 소멸.
- 이미지는 기존대로 `postScan` 바디로만 — 변경 없음.
- CTA 관심은 GA 이벤트 + 로컬 플래그(서버 영속 X). 향후 백엔드 demand 로깅은 후속.

## 에러 / 엣지

- `postSkinType` 실패: 설문은 그대로 사진 단계로 진행, 결과 타입 칩만 생략.
- 직접 진입/새로고침으로 session 비어 있음: 결과 개인화 라인 생략(graceful), 핵심 흐름 영향 없음.
- GA 비활성(dev/미설정): `trackEvent` no-op, CTA 확인 UI는 정상.

## 테스트

- `grooming.test.ts`: derivation 3분기 + 저장/조회 round-trip.
- `IntakeSurvey.test.tsx`: 5문항 진행, 완료 시 setGrooming 호출 + /trouble 이동.
- `BundleCta.test.tsx`: 클릭 시 trackEvent 발화 + "신청됨" 상태 전환.
- `Home` 테스트: 통합 카드 3개 + 통합분석 → /start.
- `RecommendSummary` 테스트: 추천 있을 때 CTA 노출 / 없을 때 미노출.
- 기존 스위트 전체 통과(SkinTypeTest 리팩터 회귀 포함).

## 비범위 (YAGNI)

- 백엔드 그루밍 반영(추천 점수 변경) — 후속.
- 실제 번들/최저가 체크아웃, 이메일 수집 — 후속(현재는 수요 신호만).
- IntakeStart/IntakeChoice 삭제 — 보존만.
