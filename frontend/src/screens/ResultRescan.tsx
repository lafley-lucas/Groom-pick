import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ScanResponse } from "../api";
import { createShareCard } from "../api";
import { Screen, Head, Body, Notice, Kicker, LinkButton } from "../ui";
import { copy } from "../copy";
import AxisSection from "./AxisSection";
import ResultActions from "./ResultActions";
import FeltFeedback from "./FeltFeedback";
import LocalBeforeAfter from "./LocalBeforeAfter";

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
  // 애프터 '관리 완료'(관대/상대 기준, eyebrow>=65 / skin>=before-5) — 변화 체감용 긍정 신호.
  const anyManaged = ba?.any_managed ?? false;
  const positive = anyImprovement || anyManaged;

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
      {/* Honest headline (C2): 긍정(개선 OR 관리완료)일 때만 "한 걸음", 아니면 중립 "나란히"(#4). */}
      <Head>{positive ? copy.rescanValid.head : copy.rescanValid.headSteady}</Head>
      <Body>{copy.rescanValid.sub}</Body>

      {/* 개선/관리완료면 축하, 아니면 중립 "유지" 노트(#4). */}
      {positive ? (
        <Notice tone="warn">{copy.rescanValid.celebrate}</Notice>
      ) : (
        comparable && <Notice>{copy.rescanValid.steadyNote}</Notice>
      )}

      {/* 사진 비포/애프터(기기에만 저장). 직전·방금 사진이 둘 다 있을 때만 렌더(없으면 null). */}
      <LocalBeforeAfter />

      {/* 비포/애프터 화면은 '코멘트 + 관리 여부'만(제품 추천은 생략 — 화면 정돈, mj 요청).
          밴드는 애프터 관대 기준(managed)이면 '관리 됨'으로 — 변화 체감. 절대점수 비노출(M5). */}
      {(ba?.axes ?? []).map((d) => {
        const view = scan.axes.find((a) => a.axis === d.axis);
        const afterBand = d.managed
          ? copy.bandLabel.well_groomed // "관리 됨"
          : view
            ? copy.bandLabel[view.band_label_key]
            : d.band_after
              ? copy.bandLabel[d.band_after]
              : "—";
        const beforeBand = d.band_before ? copy.bandLabel[d.band_before] : "—";
        return (
          <AxisSection
            key={d.axis}
            title={copy.resultCommon.axisName[d.axis as "eyebrow" | "skin"] ?? d.axis}
            band={afterBand}
            observations={view?.observations}
          >
            <p style={{ fontSize: 12, color: "var(--nl-text-muted)", marginTop: 8 }}>
              전 {beforeBand} → 후 {afterBand}
              {d.managed && (
                <strong style={{ marginLeft: 6, color: "var(--nl-accent)" }}>· 관리 완료 ✓</strong>
              )}
            </p>
          </AxisSection>
        );
      })}

      {/* ⑨ felt-accuracy feedback (C1) — rates OUR analysis, not the user (#1/#3). */}
      <FeltFeedback scanId={scan.scan_id} />

      {/* 공통 하단 네비: 이대로 진행하기(/picks) · 다시 찍기 · 홈으로. */}
      <ResultActions scan={scan} />

      {/* ⑧ opt-in(기본 OFF): '실제 개선'일 때만 공유 카드 제안(서버가 any_improvement로 422 가드). */}
      {anyImprovement && (
        <LinkButton onClick={handleMakeShareCard}>{copy.shareCard.makeCta}</LinkButton>
      )}

      {/* #6: comparison only with past self; friend-share defaults OFF. */}
      <Notice>{copy.rescanValid.shareOffNote}</Notice>
    </Screen>
  );
}
