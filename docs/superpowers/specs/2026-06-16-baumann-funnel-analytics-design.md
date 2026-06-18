# 바우만 퍼널 전환 로깅 — 설계

- 날짜: 2026-06-16
- 범위: 프론트 GA 커스텀 이벤트 4개 + 백엔드 1줄(기존 이벤트 meta 보강). 새 인프라 0.
- 결정 출처: Phase 1 후속 발전방향 #1(분포/전환 로깅) + 본 브레인스토밍. 범위 = **핵심 퍼널만**.
- 구현+커밋까지. prod 배포는 사용자 확인 후.

## 배경 / 동기

바우만 빠른 진단 리포트(`/report`)가 사진 전 미리보기로 들어갔다(PR #5, 라이브). 핵심 질문:
**"리포트 미리보기가 사진 전환을 올리나, 내리나? 어떤 타입이 덜 전환되나?"** 이를 측정한다.

코드 확인된 현재 사실:
- 라우트 pageview는 [GAListener.tsx](frontend/src/GAListener.tsx)가 라우트 변경마다 자동 전송 →
  `/start`·`/report`·`/capture` pageview는 **이미 집계됨**(거친 퍼널은 page_path로 이미 가능).
- 타입 분포는 백엔드 [analytics.py](backend/app/services/analytics.py) `baumann_report` 이벤트
  (`{baumann_type, gate}`)로 **이미 서버 집계됨**.
- `trackEvent(name, params)`([ga.ts](frontend/src/ga.ts))가 커스텀 이벤트 표준 패턴(예 `bundle_intent`).
  PROD+`VITE_GA_ID`일 때만 전송, 그 외 no-op. A5: params엔 이미지·PII 금지(불투명 코드만).

→ pageview/서버 집계로 **안 되는 것** = 전환을 타입·신뢰도·게이트로 **세그먼트**하고,
리다이렉트·실패 케이스를 분리하는 것. 이게 커스텀 이벤트가 필요한 이유.

## 이벤트 (프론트, 모두 비-PII 코드만)

| 이벤트 | 발화 지점 | params | 용도 |
|---|---|---|---|
| `survey_complete` | IntakeSurvey `finalize` 시작(14문항 완료 직후, postSkinReport 호출 전) | (없음) | 설문 완료 수 |
| `report_view` | SkinReport 마운트, 리포트가 실제 렌더될 때(리다이렉트 제외) | `{baumann_type, safety_gate, confidence}` | 리포트 본 모수(분모) |
| `report_to_photo` | SkinReport CTA 클릭 → `/trouble` | `{baumann_type, safety_gate}` | 사진 전환(분자) |
| `report_unavailable` | IntakeSurvey, postSkinReport 실패 → `/trouble` 폴백 | (없음) | 리포트 실패율 / 분모 분리 |

**핵심 지표:** `report_to_photo / report_view` = 리포트→사진 전환율. GA4에서 `baumann_type`·
`confidence`·`safety_gate`로 세그먼트.
- severe도 CTA("그래도 찍어볼래")는 `report_to_photo`를 쏘되 `safety_gate=severe`로 분리 집계.
- 실패 폴백은 `report_unavailable`로 따로 → 전환 분모(`report_view`)를 오염시키지 않음.
- `survey_complete`(완료) vs `report_view`(렌더 성공)의 차 = 리포트 렌더 실패 규모.

## 백엔드 보강 (1줄)

[main.py](backend/app/main.py) `submit_skin_report`의 기존 `baumann_report` log_event meta를
`{baumann_type, gate}` → `{baumann_type, gate, confidence}`로. `_assert_meta_safe`의 안전 스칼라
규칙 통과(짧은 enum 문자열). 서버측 신뢰도 분포가 공짜로 생김.

## 손대는 파일

- `frontend/src/screens/IntakeSurvey.tsx`: `finalize`에 `trackEvent("survey_complete")`,
  `postSkinReport().catch`에 `trackEvent("report_unavailable")`.
- `frontend/src/screens/SkinReport.tsx`: 마운트 useEffect에서 리포트 있을 때 `report_view`(1회),
  CTA `onClick`에서 nav 직전 `report_to_photo`.
- `backend/app/main.py`: `submit_skin_report` meta에 `confidence` 추가.

## 데이터 흐름 / 프라이버시

- 모든 params는 닫힌 집합 코드(baumann_type 4글자 / safety_gate·confidence enum). 이미지·자유텍스트·PII 0.
- GA 비활성(dev/미설정) 시 `trackEvent` no-op — 흐름 영향 0.
- 조회는 GA4 대시보드(인앱 대시보드 미구축).

## 에러 / 엣지

- `report_view`는 리포트가 stash에 있을 때만(없으면 `/start` 리다이렉트 → 이벤트 미발화).
- useEffect 1회 발화: report는 `useState` lazy init로 한 번 읽혀 안정적 → 중복 발화 없음.
- `trackEvent` 자체가 throw하지 않음(no-op 가드) → 퍼널 흐름 절대 안 막음.

## 테스트

- `IntakeSurvey.test.tsx`: 14문항 완료 시 `survey_complete` 발화; postSkinReport 실패 시
  `report_unavailable` 발화(+기존 /report·/trouble nav 단언 유지). `vi.mock("../ga")`.
- `SkinReport.test.tsx`: 마운트 시 `report_view`가 `{baumann_type, safety_gate, confidence}`로 발화;
  CTA 클릭 시 `report_to_photo` 발화; stash 없으면(리다이렉트) `report_view` 미발화.
- 백엔드 `test_baumann_endpoint.py`: `baumann_report` 이벤트 meta에 `confidence` 포함(AnalyticsEvent 조회).
- 기존 스위트 전체 통과.

## 비범위 (YAGNI)

- 문항별 이탈률(survey_progress), `survey_start`(이미 `/start` pageview), 인앱 대시보드, 타입 분포(이미 서버).
