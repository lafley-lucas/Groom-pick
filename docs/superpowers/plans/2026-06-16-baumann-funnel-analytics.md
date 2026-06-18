# 바우만 퍼널 전환 로깅 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 바우만 리포트 퍼널의 전환을 측정하는 GA 커스텀 이벤트 4개 + 서버 `baumann_report` 이벤트에 confidence 보강.

**Architecture:** 기존 `trackEvent`(ga.ts) 재사용 — IntakeSurvey와 SkinReport의 퍼널 seam에 비-PII 이벤트를 심고, 백엔드는 기존 log_event meta 1필드만 추가. 새 인프라 0.

**Tech Stack:** React + TS + Vitest + RTL / FastAPI + SQLAlchemy + pytest.

## Global Constraints

- A5/#9: GA params·log meta에 이미지·자유텍스트·PII 절대 금지 — 닫힌 집합 코드만(baumann_type 4글자, safety_gate/confidence enum).
- `trackEvent`는 PROD+`VITE_GA_ID`에서만 전송, 그 외 no-op이며 절대 throw하지 않음 — 퍼널 흐름을 막지 않는다.
- 백엔드 `log_event` meta는 `_assert_meta_safe` 통과해야 함(bool/int/None/≤64자 enum 문자열만).
- 기존 테스트 전부 통과 유지. 프론트 ga 모킹은 `vi.hoisted` 패턴([BundleCta.test.tsx](frontend/src/screens/BundleCta.test.tsx) 참고).

참조 spec: `docs/superpowers/specs/2026-06-16-baumann-funnel-analytics-design.md`

---

## Task 1: 백엔드 baumann_report 이벤트에 confidence 추가

**Files:**
- Modify: `backend/app/main.py` (`submit_skin_report` 핸들러의 `log_event(... meta=...)`)
- Test: `backend/tests/test_baumann_endpoint.py` (테스트 1개 추가)

**Interfaces:**
- Consumes: `score_baumann(...)` → `BaumannProfile.overall_confidence` (`"low"|"med"|"high"`), `log_event(session, event_type=, user_id=, meta=)`.
- Produces: `baumann_report` AnalyticsEvent의 meta = `{"baumann_type", "gate", "confidence"}`.

- [ ] **Step 1: 실패하는 테스트 추가**

`backend/tests/test_baumann_endpoint.py` 상단 import에 `AnalyticsEvent`를 추가:
```python
from app.models.analytics import AnalyticsEvent
```
그리고 파일 끝에 테스트 추가:
```python
def test_baumann_report_event_logs_confidence(client):
    """baumann_report 이벤트 meta에 baumann_type·gate·confidence(닫힌 집합 코드만)."""
    c, TestingSession = client
    _post(c, _answers(q1="neutral"))  # neutral → confidence low
    s = TestingSession()
    try:
        ev = s.scalar(
            select(AnalyticsEvent).where(AnalyticsEvent.event_type == "baumann_report")
        )
        assert ev is not None
        assert ev.meta["confidence"] == "low"
        assert ev.meta["baumann_type"]  # 4글자 코드 존재
        assert ev.meta["gate"] == "none"
    finally:
        s.close()
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_baumann_endpoint.py::test_baumann_report_event_logs_confidence -q`
Expected: FAIL — `KeyError: 'confidence'` (meta에 아직 없음).

- [ ] **Step 3: meta에 confidence 추가**

`backend/app/main.py`의 `submit_skin_report` 핸들러에서 이 줄을 찾는다:
```python
            meta={"baumann_type": profile.baumann_type, "gate": profile.safety_gate},
```
다음으로 교체:
```python
            meta={
                "baumann_type": profile.baumann_type,
                "gate": profile.safety_gate,
                "confidence": profile.overall_confidence,
            },
```

- [ ] **Step 4: 테스트 통과 + 회귀 확인**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest tests/test_baumann_endpoint.py -q`
Expected: PASS (9 passed — 기존 8 + 신규 1).

- [ ] **Step 5: 커밋**

```bash
git add backend/app/main.py backend/tests/test_baumann_endpoint.py
git commit -m "feat(analytics): baumann_report 이벤트 meta에 confidence 추가"
```

---

## Task 2: IntakeSurvey 퍼널 이벤트 (survey_complete / report_unavailable)

**Files:**
- Modify: `frontend/src/screens/IntakeSurvey.tsx` (import + `finalize`)
- Test: `frontend/src/screens/IntakeSurvey.test.tsx` (ga 모킹 + 2 단언)

**Interfaces:**
- Consumes: `trackEvent(name: string, params?: Record<string, unknown>)` from `../ga`.
- Produces: `trackEvent("survey_complete")` (완료 시), `trackEvent("report_unavailable")` (리포트 실패 폴백 시).

- [ ] **Step 1: 테스트에 ga 모킹 + 단언 추가**

`frontend/src/screens/IntakeSurvey.test.tsx`를 연다. 기존 mock 블록 근처(다른 `vi.mock` 옆)에 추가:
```tsx
const h = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("../ga", () => ({ trackEvent: h.trackEvent }));
```
`beforeEach`에 `h.trackEvent.mockClear();`를 추가(다른 mockClear/clear 옆).
그리고 기존 테스트에 단언을 추가한다 — "완료 시 postSkinReport 호출 + 리포트 stash + /report 이동" 테스트의 `await waitFor(() => expect(navigate).toHaveBeenCalledWith("/report"));` 다음 줄에:
```tsx
    expect(h.trackEvent).toHaveBeenCalledWith("survey_complete");
```
"postSkinReport 실패 시 폴백으로 /trouble 이동" 테스트의 `await waitFor(() => expect(navigate).toHaveBeenCalledWith("/trouble"));` 다음 줄에:
```tsx
    expect(h.trackEvent).toHaveBeenCalledWith("report_unavailable");
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/screens/IntakeSurvey.test.tsx`
Expected: FAIL — `survey_complete`/`report_unavailable`가 호출되지 않음(아직 미구현).

- [ ] **Step 3: IntakeSurvey에 이벤트 발화 추가**

`frontend/src/screens/IntakeSurvey.tsx` 상단 import에 추가(다른 import 옆):
```tsx
import { trackEvent } from "../ga";
```
`finalize` 함수를 다음으로 교체(`survey_complete`를 postSkinReport 전에, `report_unavailable`을 catch에):
```tsx
  function finalize(b: BaumannAnswers, g: GroomingAnswers) {
    setGrooming(g);
    preloadFaceLandmarker(); // 카메라 화면 체감 단축(IntakeChoice와 동일 패턴)
    trackEvent("survey_complete"); // 퍼널 분모 — 14문항 완료 수(비-PII)
    postSkinReport(b)
      .then((report: SkinReport) => {
        stashReport(report); // 세션 stash → /report가 즉시 읽는다(새로고침 폴백은 GET)
        nav("/report");
      })
      .catch(() => {
        // 리포트 실패: 핵심 흐름(셀피)은 그대로 — 트러블 자가보고로 직행(graceful).
        trackEvent("report_unavailable"); // 리포트 렌더 실패 규모 측정 + 전환 분모서 분리
        nav("/trouble");
      });
  }
```

- [ ] **Step 4: 테스트 통과 + 타입체크**

Run: `cd frontend && npx vitest run src/screens/IntakeSurvey.test.tsx && npx tsc --noEmit`
Expected: PASS (3 passed), tsc 0 에러.

- [ ] **Step 5: 커밋**

```bash
git add frontend/src/screens/IntakeSurvey.tsx frontend/src/screens/IntakeSurvey.test.tsx
git commit -m "feat(analytics): IntakeSurvey survey_complete/report_unavailable 이벤트"
```

---

## Task 3: SkinReport 퍼널 이벤트 (report_view / report_to_photo)

**Files:**
- Modify: `frontend/src/screens/SkinReport.tsx` (import + report_view useEffect + CTA onClick)
- Test: `frontend/src/screens/SkinReport.test.tsx` (ga 모킹 + 3 단언)

**Interfaces:**
- Consumes: `trackEvent` from `../ga`; `report.baumann_type`, `report.safety_gate`, `report.confidence` (SkinReport 타입).
- Produces: `trackEvent("report_view", {baumann_type, safety_gate, confidence})` (마운트, 리포트 있을 때 1회), `trackEvent("report_to_photo", {baumann_type, safety_gate})` (CTA 클릭).

- [ ] **Step 1: 테스트에 ga 모킹 + 단언 추가**

`frontend/src/screens/SkinReport.test.tsx`를 연다. `react-router-dom` mock 블록 옆에 추가:
```tsx
const h = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("../ga", () => ({ trackEvent: h.trackEvent }));
```
`beforeEach`에 `h.trackEvent.mockClear();` 추가.
그리고 새 테스트 3개를 describe 블록 끝에 추가:
```tsx
  it("마운트 시 report_view가 타입·게이트·신뢰도로 발화한다", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(h.trackEvent).toHaveBeenCalledWith("report_view", {
      baumann_type: "OSPW",
      safety_gate: "none",
      confidence: "low",
    });
  });

  it("CTA 클릭 시 report_to_photo가 발화한다", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    fireEvent.click(screen.getByText(/사진/));
    expect(h.trackEvent).toHaveBeenCalledWith("report_to_photo", {
      baumann_type: "OSPW",
      safety_gate: "none",
    });
  });

  it("stash 없으면(리다이렉트) report_view 미발화", () => {
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(h.trackEvent).not.toHaveBeenCalledWith("report_view", expect.anything());
  });
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/screens/SkinReport.test.tsx`
Expected: FAIL — report_view/report_to_photo 미발화.

- [ ] **Step 3: SkinReport에 이벤트 발화 추가**

`frontend/src/screens/SkinReport.tsx` 상단 import에 추가:
```tsx
import { trackEvent } from "../ga";
```
기존 redirect useEffect 바로 아래에 report_view useEffect를 추가(별도 effect로 둔다 — 리다이렉트와 추적 관심사 분리):
```tsx
  // 리포트가 실제 렌더될 때 1회 — 전환 분모(report는 lazy init라 안정적, 중복 발화 없음).
  useEffect(() => {
    if (report) {
      trackEvent("report_view", {
        baumann_type: report.baumann_type,
        safety_gate: report.safety_gate,
        confidence: report.confidence,
      });
    }
  }, [report]);
```
그리고 CTA의 `<PrimaryButton onClick={() => nav("/trouble")}>` 를 다음으로 교체:
```tsx
        <PrimaryButton
          onClick={() => {
            trackEvent("report_to_photo", {
              baumann_type: report.baumann_type,
              safety_gate: report.safety_gate,
            });
            nav("/trouble");
          }}
        >
```
(PrimaryButton의 children 텍스트는 그대로 유지.)

- [ ] **Step 4: 테스트 통과 + 타입체크**

Run: `cd frontend && npx vitest run src/screens/SkinReport.test.tsx && npx tsc --noEmit`
Expected: PASS (기존 6 + 신규 3 = 9 passed), tsc 0 에러.

- [ ] **Step 5: 커밋**

```bash
git add frontend/src/screens/SkinReport.tsx frontend/src/screens/SkinReport.test.tsx
git commit -m "feat(analytics): SkinReport report_view/report_to_photo 이벤트"
```

---

## Task 4: 전체 회귀 + 타입체크 + 빌드

**Files:** 없음(검증 전용)

- [ ] **Step 1: 프론트 전체 + 타입체크 + 빌드**

Run: `cd frontend && npx vitest run && npx tsc --noEmit && npm run build`
Expected: 전부 PASS, tsc 0 에러, 빌드 성공.

- [ ] **Step 2: 백엔드 전체**

Run: `cd backend && ./.venv/Scripts/python.exe -m pytest -q`
Expected: 전부 PASS.

- [ ] **Step 3: 변경 없음 확인(앞 태스크에서 커밋 완료)**

Run: `git status`
Expected: clean.

---

## 배포 노트 (사용자 확인 후)

- 순수 계측 추가 — 마이그레이션 없음. main 머지 시 Vercel/Railway 자동 배포로 라이브.
- GA 이벤트는 PROD+`VITE_GA_ID`에서만 전송. 조회는 GA4 대시보드(이벤트: survey_complete / report_view / report_to_photo / report_unavailable; baumann_report meta.confidence는 서버 분석용).

## 비범위 (YAGNI)

문항별 이탈률, survey_start, 인앱 대시보드, 타입 분포(이미 서버 집계).
