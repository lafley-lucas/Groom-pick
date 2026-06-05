// F4.4 — LockedAxisCard. An axis the ENGINE does not have yet (면도/구레나룻, gate ①). It shows
// a launch-date teaser + an "알림 받기" demand-signal button. There is deliberately NO score,
// NO band, NO analysis, and NO "diagnosis" word on this card — a locked axis has none of those
// (M5/§6.3, #8). The tone is additive and steering ("지금은 눈썹·피부부터"), never blaming (#4),
// and never a looks / bone-structure judgement (#1/#3).
//
// `isValidated` is the kill switch: when an axis is validated (6/11 launch passes gate ①), this
// card returns null and the axis becomes a normal validated axis — no other code changes (F4.4).
// In v0 both shave/sideburn are unvalidated, so callers pass isValidated={false}.
//
// TODO(post-launch): once /api/quest/current (or a new axis-status endpoint) reports the live
// is_validated flag, source it from the API instead of the hardcoded `false` at the call sites.
import { launchCopy } from "../config/axisLaunch";
import { copy } from "../copy";

export default function LockedAxisCard({
  axis,
  isValidated,
  onRequestNotify,
  notifyRequested,
}: {
  axis: "shave" | "sideburn";
  isValidated: boolean;
  onRequestNotify: (axis: "shave" | "sideburn") => void;
  notifyRequested: boolean;
}) {
  // Validated -> this card is gone; the axis is real and renders through the normal path.
  if (isValidated) return null;

  const label = copy.lockedAxis.names[axis] ?? axis;
  const launch = launchCopy(axis, isValidated);

  return (
    <li
      style={{
        listStyle: "none",
        padding: "var(--nl-card-pad)",
        marginTop: 8,
        border: "1px dashed var(--nl-border-strong)",
        borderRadius: "var(--nl-card-radius)",
        background: "var(--nl-surface)",
      }}
    >
      <div style={{ fontSize: 15, fontWeight: 600, color: "var(--nl-text-muted)" }}>
        <span aria-hidden>🔒</span> {label}
      </div>
      {/* Launch line — "M월 D일 출시 예정" before the date, "막바지 준비 중" after (graceful). */}
      {launch && (
        <p style={{ fontSize: 13, color: "var(--nl-text-secondary)", marginTop: 6 }}>
          {launch}
        </p>
      )}
      <p style={{ fontSize: 13, color: "var(--nl-text-muted)", marginTop: 6 }}>
        {copy.lockedAxis.steer}
      </p>
      {/* Demand signal (F4.4). Disabled once requested so one device can't inflate the count. */}
      <button
        type="button"
        disabled={notifyRequested}
        onClick={() => onRequestNotify(axis)}
        style={{
          marginTop: 12,
          padding: "10px 14px",
          border: "1px solid var(--nl-border-strong)",
          borderRadius: "var(--nl-card-radius)",
          background: "transparent",
          color: notifyRequested ? "var(--nl-text-muted)" : "var(--nl-text-primary)",
          fontSize: 14,
          fontWeight: 600,
          cursor: notifyRequested ? "default" : "pointer",
          font: "inherit",
        }}
      >
        {notifyRequested ? copy.lockedAxis.notifyDone : copy.lockedAxis.notify}
      </button>
      {/* No score / band / analysis / diagnosis on this card — the axis has none (M5/#8). */}
    </li>
  );
}
