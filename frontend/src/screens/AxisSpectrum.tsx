// 4축 스펙트럼 한 줄(spec §5.3) — 좌=first_pole, 우=second_pole. 마커는 strength_band 5단 위치.
// 신호등 금지: 트랙은 중립, 마커는 브론즈 accent. 숫자 점수는 노출하지 않는다(M5).
import type { AxisResult } from "../api";

// first_pole이 왼쪽. strength_band → 트랙상 위치(%).
const POS: Record<string, number> = {
  strong_first: 8,
  moderate_first: 28,
  weak: 50,
  moderate_second: 72,
  strong_second: 92,
};

export default function AxisSpectrum({ axis }: { axis: AxisResult }) {
  const left = POS[axis.strength_band] ?? 50;
  const firstActive = axis.strength_band.endsWith("first");
  const secondActive = axis.strength_band.endsWith("second");
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--nl-text-primary)" }}>{axis.axis_name}</span>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--nl-accent)" }}>{axis.strength_label}</span>
      </div>
      <div style={{ position: "relative", height: 8, borderRadius: 99, background: "var(--nl-surface-2)" }}>
        <span
          aria-hidden
          style={{
            position: "absolute", top: "50%", left: `${left}%`, transform: "translate(-50%,-50%)",
            width: 16, height: 16, borderRadius: 99, background: "var(--nl-accent)",
            boxShadow: "var(--nl-shadow-cta)",
          }}
        />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
        <span style={{ fontSize: 12, fontWeight: firstActive ? 700 : 600,
          color: "var(--nl-text-secondary)" }}>{axis.first_label}</span>
        <span style={{ fontSize: 12, fontWeight: secondActive ? 700 : 600, color: "var(--nl-text-secondary)" }}>{axis.second_label}</span>
      </div>
    </div>
  );
}
