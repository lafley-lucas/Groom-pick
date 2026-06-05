import type { AxisView } from "../api";
import { copy } from "../copy";

// Shared per-axis renderer for the result screens (§9.2 골격).
//
// Hard constraints, enforced by WHAT we render:
//   * #1/#3 — we show the groomed-state BAND LABEL (a stage word) + the engine's additive
//     observation + the next-step quest. We never render the raw numeric score here and
//     never add appearance/looks/bone-structure language.
//   * #4 — additive: a "next step" (quest), not a deficiency callout.
export function AxisList({ axes }: { axes: AxisView[] }) {
  if (axes.length === 0) return null;
  return (
    <div style={{ marginTop: 20 }}>
      {axes.map((a) => (
        <div
          key={a.axis}
          style={{
            marginTop: 14,
            padding: "var(--nl-card-pad)",
            borderRadius: "var(--nl-card-radius)",
            border: "1px solid var(--nl-border)",
            background: "var(--nl-surface)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>
              {copy.resultCommon.axisName[a.axis as "eyebrow" | "skin"] ?? a.axis}
            </span>
            {/* band label = additive STAGE, never a number/grade (M5/#1) */}
            <span style={{ fontSize: 13, color: "var(--nl-text-muted)" }}>
              {copy.bandLabel[a.band_label_key]}
            </span>
          </div>
          <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--nl-text-secondary)", marginTop: 8 }}>
            {a.observations}
          </p>
          <p style={{ fontSize: 13, marginTop: 8, color: "var(--nl-text-primary)" }}>
            <strong>{copy.resultCommon.questLabel}: </strong>
            {a.quest}
          </p>
        </div>
      ))}
    </div>
  );
}
