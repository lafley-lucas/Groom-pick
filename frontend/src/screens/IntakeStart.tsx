// 인테이크 1단계 — 축 선택 (핸드오프 §3.1). 눈썹/피부 활성, 수염·구렛나루·콧털 준비중(토스트).
// 모든 입구는 결국 셀피로 funnel — 여기서 고른 축으로 다음 화면에서 방법/제품/셀피를 정한다.
import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { Screen, Head, Body, ChoiceCard } from "../ui";

const toastStyle: CSSProperties = {
  position: "fixed",
  left: "50%",
  bottom: 40,
  transform: "translateX(-50%)",
  maxWidth: "calc(var(--nl-app-max) - 40px)",
  background: "var(--nl-surface-2)",
  border: "1px solid var(--nl-accent-soft)",
  borderRadius: 12,
  padding: "12px 18px",
  fontSize: 13,
  color: "var(--nl-text-primary)",
  boxShadow: "0 8px 30px rgba(0,0,0,0.4)",
  zIndex: 60,
};

export default function IntakeStart() {
  const nav = useNavigate();
  const [toast, setToast] = useState<string | null>(null);

  function comingSoon() {
    setToast("수염·구렛나루·콧털은 곧 열려요 (1주일 뒤) 🙌");
    window.setTimeout(() => setToast(null), 2200);
  }

  return (
    <Screen>
      <Head>무엇을 관리해볼까?</Head>
      <Body>하나만 골라. 사진 한 장으로 거기에 맞는 것만 알려줄게.</Body>

      <ChoiceCard title="눈썹" sub="라인·잔털 정리" onClick={() => nav("/intake/eyebrow")} />
      <ChoiceCard title="피부" sub="5단계 루틴 추천" onClick={() => nav("/intake/skin")} />

      <div
        role="button"
        tabIndex={0}
        onClick={comingSoon}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") comingSoon();
        }}
        style={{
          marginTop: 14,
          padding: "var(--nl-card-pad)",
          borderRadius: "var(--nl-card-radius)",
          border: "1px dashed var(--nl-border-strong)",
          background: "transparent",
          opacity: 0.7,
          cursor: "pointer",
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 600, color: "var(--nl-text-secondary)" }}>
          수염 · 구렛나루 · 콧털
        </div>
        <div style={{ fontSize: 13, marginTop: 4, color: "var(--nl-text-muted)" }}>
          준비중 · 1주일 뒤에 열려요
        </div>
      </div>

      {toast && <div style={toastStyle}>{toast}</div>}
    </Screen>
  );
}
