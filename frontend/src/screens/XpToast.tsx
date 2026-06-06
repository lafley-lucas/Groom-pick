// XP 획득 토스트 (핸드오프 §8, CP-11). 퀘스트 완료·구매/배송 확인 시 "+N XP" 떠올랐다 사라짐.
// 신호등 색 금지(§9) — 베이지/소프트 액센트. 레벨업도 비난 0(#4): 레벨은 오르기만 한다.
// pointerEvents:none — 화면 위에 떠도 탭을 막지 않는다. duration 후 onDone 호출(자동 소멸).
import { useEffect, type CSSProperties } from "react";

const wrap: CSSProperties = {
  position: "fixed",
  left: 0,
  right: 0,
  top: 24,
  display: "flex",
  justifyContent: "center",
  zIndex: 60,
  pointerEvents: "none",
};

const pill: CSSProperties = {
  background: "var(--nl-surface-2)",
  border: "1px solid var(--nl-accent-soft)",
  borderRadius: 99,
  padding: "10px 18px",
  boxShadow: "0 8px 28px rgba(0,0,0,0.35)",
  fontSize: 14,
  fontWeight: 600,
  color: "var(--nl-text-primary)",
  display: "flex",
  alignItems: "center",
  gap: 8,
};

export default function XpToast({
  xp,
  leveledUp = false,
  levelName,
  onDone,
  durationMs = 1800,
}: {
  xp: number;
  leveledUp?: boolean;
  levelName?: string;
  onDone?: () => void;
  durationMs?: number;
}) {
  useEffect(() => {
    const t = setTimeout(() => onDone?.(), durationMs);
    return () => clearTimeout(t);
  }, [onDone, durationMs]);

  return (
    <div style={wrap} role="status" aria-live="polite">
      <div style={pill}>
        <span style={{ color: "var(--nl-accent)", fontWeight: 800 }}>+{xp} XP</span>
        {leveledUp && <span>· 🎉 {levelName ? `${levelName} 달성` : "레벨 업"}</span>}
      </div>
    </div>
  );
}
