import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ScanResponse, AxisDelta } from "../api";
import { createShareCard } from "../api";
import { Screen, Head, Body, Notice, Kicker, PrimaryButton, LinkButton } from "../ui";
import { copy } from "../copy";
import { AxisList } from "./axisList";
import FeltFeedback from "./FeltFeedback";

// S-Rescan-Valid (§9.1 row 4, step ⑥). The rich before/after screen.
//
// Hard constraints enforced by WHAT we render:
//   * M5/§6.3 — we render BAND-LABEL transitions (e.g. 시작 단계 → 관리 중), never a number.
//     The payload carries no raw score in before_after, so there is nothing to leak.
//   * #4 — a "down"/"same" direction is shown NEUTRALLY ("유지 중"), never "나빠졌다"/blame.
//     The celebration appears ONLY when any_improvement is true (a comparable up-move).
//   * #6 — comparison is only with the user's past self; friend-share stays OFF (shareOffNote).
//   * #1/#3 — no appearance/looks/bone-structure wording; only stage band labels + the
//     engine's own additive observation/quest text (already inside `scan.axes`, via AxisList).
//   * C2 — if `comparable` is false (shouldn't reach here on a Valid branch, but defensively)
//     we do NOT claim improvement: no celebration, transitions still shown for context only.
export default function ResultRescan({ scan }: { scan: ScanResponse }) {
  const navigate = useNavigate();
  const ba = scan.before_after;

  // Defensive: a Valid branch always carries before_after, but if it's somehow absent we
  // fall back to a plain read (band labels via AxisList) and claim no delta.
  const comparable = ba?.comparable ?? false;
  const anyImprovement = comparable && (ba?.any_improvement ?? false);

  // ⑧ share card is OPT-IN (default OFF): no auto-share. Only offered on a real improvement
  // ("개선 자랑만") — minting POSTs the scan id; the server signs the card (B5) and re-checks
  // ownership. On success we navigate to the verified card; on failure we stay put (A5: the
  // error body — which the server never fills with user content anyway — is not surfaced).
  const [minting, setMinting] = useState(false);
  async function handleMakeShareCard() {
    if (minting) return;
    setMinting(true);
    try {
      const res = await createShareCard(scan.scan_id);
      navigate("/share", { state: { token: res.token } });
    } catch {
      setMinting(false);
    }
  }

  return (
    <Screen>
      <Kicker>{copy.rescanValid.kicker}</Kicker>
      {/* Honest headline (C2): "한 걸음" only when something truly improved; otherwise a
          neutral "나란히" so the headline never implies progress the body doesn't show (#4). */}
      <Head>{anyImprovement ? copy.rescanValid.head : copy.rescanValid.headSteady}</Head>
      <Body>{copy.rescanValid.sub}</Body>

      {/* Celebration ONLY on a true improvement; otherwise a neutral "유지" note (#4). */}
      {anyImprovement ? (
        <Notice tone="warn">{copy.rescanValid.celebrate}</Notice>
      ) : (
        comparable && <Notice>{copy.rescanValid.steadyNote}</Notice>
      )}

      {/* Per-axis band-label transitions (시작 단계 → 관리 중). No numbers (M5). */}
      {comparable && ba && <DeltaList axes={ba.axes} />}

      {/* The engine's additive observation + next-step quest per axis (#1/#3/#4). */}
      <AxisList axes={scan.axes} />

      {/* ⑨ felt-accuracy feedback (C1) — rates OUR analysis, not the user (#1/#3). */}
      <FeltFeedback scanId={scan.scan_id} />

      {/* "퀘스트 이어가기" continues to the quest + recommendations (/quest), not the camera.
          scan state is forwarded for the quest's opt-in F3 marker detail (#9: scores only). */}
      <PrimaryButton onClick={() => navigate("/quest", { state: { scan } })}>
        {copy.rescanValid.cta}
      </PrimaryButton>

      {/* ⑧ opt-in (default OFF): offered ONLY on a real improvement — the card is an
          "개선 자랑" of your own progress, not a friend comparison (#6). */}
      {anyImprovement && (
        <LinkButton onClick={handleMakeShareCard}>{copy.shareCard.makeCta}</LinkButton>
      )}

      {/* #6: comparison only with past self; friend-share defaults OFF. */}
      <Notice>{copy.rescanValid.shareOffNote}</Notice>
    </Screen>
  );
}

// Band-label transition list (before → after). A coarse direction word is appended
// NEUTRALLY ("올라감" / "유지 중") — a dip is never phrased as a loss/blame (#4).
function DeltaList({ axes }: { axes: AxisDelta[] }) {
  if (axes.length === 0) return null;
  return (
    <div style={{ marginTop: 20 }}>
      {axes.map((d) => {
        const before = d.band_before ? copy.bandLabel[d.band_before] : "—";
        const after = d.band_after ? copy.bandLabel[d.band_after] : "—";
        return (
          <div
            key={d.axis}
            style={{
              marginTop: 12,
              padding: "var(--nl-card-pad)",
              borderRadius: "var(--nl-card-radius)",
              border: "1px solid var(--nl-border)",
              background: "var(--nl-surface)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 600 }}>
              {copy.resultCommon.axisName[d.axis as "eyebrow" | "skin"] ?? d.axis}
            </span>
            <span style={{ fontSize: 13, color: "var(--nl-text-secondary)" }}>
              {/* band-label transition only — never a number */}
              {before} → {after}
              {d.improvement && (
                <strong style={{ marginLeft: 8, color: "var(--nl-accent)" }}>
                  {copy.rescanValid.dir.up}
                </strong>
              )}
              {!d.improvement && (
                <span style={{ marginLeft: 8, color: "var(--nl-text-muted)" }}>
                  {copy.rescanValid.dir[d.direction]}
                </span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
