// 통합 설문(2026-06-16): 바우만 12문항 + 그루밍 2문항 = 14. 한 화면 한 문항·탭 자동진행.
// q1~q12 → postSkinReport(서버 채점), 그루밍 2 → sessionStorage. 완료 → 리포트 stash → /report.
// 끝은 여전히 셀피: /report의 CTA가 /trouble→/capture로 잇는다(§3 불변식). 진단 아님(#8).
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { postSkinReport, type BaumannAnswers, type SkinReport } from "../api";
import { preloadFaceLandmarker } from "../camera/useFaceLandmarker";
import { BAUMANN_QUESTIONS, GROOMING_QUESTIONS } from "../survey/baumannQuestions";
import { setGrooming, type GroomingAnswers } from "../survey/grooming";
import { stashReport } from "../survey/reportStash";
import { trackEvent } from "../ga";
import { usePageMeta } from "../seo";
import { Screen, Kicker, Head, Body, Notice } from "../ui";

const TOTAL = BAUMANN_QUESTIONS.length + GROOMING_QUESTIONS.length; // 14

export default function IntakeSurvey() {
  usePageMeta(
    "내 피부·그루밍 맞춤 진단 시작 | 그룸픽",
    "사진 한 장으로 시작하는 남성 맞춤 그루밍·스킨케어 진단. 무료로 지금 시작해요.",
  );
  const nav = useNavigate();
  const [baumann, setBaumann] = useState<Partial<BaumannAnswers>>({});
  const [groom, setGroom] = useState<Partial<GroomingAnswers>>({});

  // 진행 인덱스: 바우만 12개를 순서대로 채우고, 그다음 그루밍 2개.
  const bIdx = BAUMANN_QUESTIONS.findIndex((q) => !(baumann as Record<string, unknown>)[q.key]);
  const inBaumann = bIdx !== -1;
  const gIdx = GROOMING_QUESTIONS.findIndex((q) => !(groom as Record<string, unknown>)[q.key]);
  const idx = inBaumann ? bIdx : BAUMANN_QUESTIONS.length + (gIdx === -1 ? 0 : gIdx);
  const q = inBaumann ? BAUMANN_QUESTIONS[bIdx] : GROOMING_QUESTIONS[Math.max(gIdx, 0)];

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

  function pick(code: string) {
    if (inBaumann) {
      const next = { ...baumann, [q.key]: code } as Partial<BaumannAnswers>;
      setBaumann(next);
      maybeFinish(next, groom);
      return;
    }
    const next = { ...groom, [q.key]: code } as Partial<GroomingAnswers>;
    setGroom(next);
    maybeFinish(baumann, next);
  }

  function maybeFinish(b: Partial<BaumannAnswers>, g: Partial<GroomingAnswers>) {
    const bDone = BAUMANN_QUESTIONS.every((x) => (b as Record<string, unknown>)[x.key]);
    const gDone = GROOMING_QUESTIONS.every((x) => (g as Record<string, unknown>)[x.key]);
    if (bDone && gDone) finalize(b as BaumannAnswers, g as GroomingAnswers);
  }

  return (
    <Screen>
      <Kicker>설문 · {idx + 1}/{TOTAL}</Kicker>
      <Head>{q.question}</Head>
      {"hint" in q && q.hint && <Body>{q.hint}</Body>}
      {idx === BAUMANN_QUESTIONS.length && (
        <Body>이제 그루밍 습관만 두 개 더 — 더 잘 맞게 골라드리려고요.</Body>
      )}

      {q.options.map((o) => (
        <button
          key={o.code}
          type="button"
          className="nl-press"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            width: "100%",
            textAlign: "left",
            marginTop: 12,
            padding: "var(--nl-card-pad)",
            borderRadius: "var(--nl-card-radius)",
            border: "1px solid var(--nl-border)",
            background: "var(--nl-surface)",
            color: "var(--nl-text-primary)",
            cursor: "pointer",
            font: "inherit",
          }}
          onClick={() => pick(o.code)}
        >
          <span style={{ fontSize: 15, fontWeight: 600 }}>{o.label}</span>
        </button>
      ))}

      <Notice>진단이 아니에요. 답변으로 더 잘 맞는 걸 골라드려요.</Notice>
    </Screen>
  );
}
