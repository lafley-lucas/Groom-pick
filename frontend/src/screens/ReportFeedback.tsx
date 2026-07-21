// 타입 리포트 마이크로 피드백(§B-3-9): "리포트가 내 피부랑 맞나요? 👍/👎".
// fire-and-forget — 실패 무시(A5: 본문 로깅 0). 자유 텍스트 없음.
import { useState, type CSSProperties } from "react";
import { postReportFeedback } from "../api";
import { trackEvent } from "../ga";

const btn: CSSProperties = {
  flex: 1,
  padding: "10px 0",
  borderRadius: "var(--nl-radius-sm)",
  border: "1px solid var(--nl-border)",
  background: "var(--nl-surface)",
  color: "var(--nl-text-primary)",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
  font: "inherit",
};

export default function ReportFeedback({ instrumentId }: { instrumentId: string }) {
  const [sent, setSent] = useState(false);

  function send(helpful: boolean) {
    setSent(true);
    trackEvent("report_feedback", { instrument_id: instrumentId, helpful });
    postReportFeedback(instrumentId, helpful).catch(() => {});
  }

  return (
    <div
      style={{
        marginTop: 20,
        padding: "var(--nl-card-pad)",
        borderRadius: "var(--nl-card-radius)",
        background: "var(--nl-surface-2)",
      }}
    >
      {sent ? (
        <p style={{ margin: 0, fontSize: 13, color: "var(--nl-text-secondary)", textAlign: "center" }}>
          고마워요! 리포트를 더 다듬는 데 쓸게요.
        </p>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--nl-text-primary)", textAlign: "center" }}>
            리포트가 내 피부랑 맞나요?
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
            <button type="button" className="nl-press" style={btn} onClick={() => send(true)}>
              👍 맞아요
            </button>
            <button type="button" className="nl-press" style={btn} onClick={() => send(false)}>
              👎 갸우뚱
            </button>
          </div>
        </>
      )}
    </div>
  );
}
