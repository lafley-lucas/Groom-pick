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
import ProductPicks from "./ProductPicks";
import SkinPlanView from "./SkinPlanView";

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
export default function ResultRescan({
  scan,
  checkAxis,
}: {
  scan: ScanResponse;
  checkAxis?: string;
}) {
  const navigate = useNavigate();
  const ba = scan.before_after;

  // Defensive: a Valid branch always carries before_after, but if it's somehow absent we
  // fall back to a plain read (band labels via AxisList) and claim no delta.
  const comparable = ba?.comparable ?? false;
  const anyImprovement = comparable && (ba?.any_improvement ?? false);
  // 애프터 '관리 완료'(관대/상대 기준, eyebrow>=65 / skin>=before-5) — 변화 체감용 긍정 신호.
  const anyManaged = ba?.any_managed ?? false;
  const positive = anyImprovement || anyManaged;
  // 퀘스트를 완료한 축은 '관리된 영역' — 비포/애프터·관리상태만 보이고 제품은 숨긴다.
  // 완료 안 한 축은 평소처럼 추천 제품을 노출(화면 정돈은 유지하되 미완료 축은 구매 경로 살림).
  const completed = new Set(scan.completed_axes ?? []);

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

      {/* #3: 전역 자동노출 제거. 비포/애프터는 '관리한 축(checkAxis)' 섹션 안에서만 띄운다(아래 루프). */}

      {/* 축별: 퀘스트 완료한 축은 '코멘트 + 비포/애프터 + 관리 여부'만(제품 숨김 — 관리된 영역).
          완료 안 한 축은 비포/애프터 줄 + 추천 제품을 함께 노출(구매 경로 유지). 절대점수 비노출(M5).
          비완료 피부는 5단계 플랜(SkinPlanView)이 밴드·관찰·제품을 통째로 보여주므로 그걸로 대체. */}
      {(ba?.axes ?? []).map((d) => {
        const view = scan.axes.find((a) => a.axis === d.axis);
        const isCompleted = completed.has(d.axis);
        const afterBand = d.managed
          ? copy.bandLabel.well_groomed // "관리 됨"
          : view
            ? copy.bandLabel[view.band_label_key]
            : d.band_after
              ? copy.bandLabel[d.band_after]
              : "—";
        const beforeBand = d.band_before ? copy.bandLabel[d.band_before] : "—";

        // 완료 안 한 피부: 전체 플랜(제품 포함)으로 노출. (자체 헤더가 있어 중복 방지차 AxisSection 생략.)
        if (!isCompleted && d.axis === "skin" && scan.skin) {
          return <SkinPlanView key={d.axis} plan={scan.skin} />;
        }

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
            {/* #3: '관리한 축'으로 확인하러 들어온 경우에만, 그 축 자리에 전/후 사진을 띄운다. */}
            {checkAxis === d.axis && (
              <LocalBeforeAfter
                axisLabel={copy.resultCommon.axisName[d.axis as "eyebrow" | "skin"] ?? d.axis}
              />
            )}
            {/* 완료 안 한 눈썹: 비포/애프터 줄 아래 추천템을 다시 노출. */}
            {!isCompleted && d.axis === "eyebrow" && (
              <ProductPicks
                title="눈썹 추천템"
                axis="eyebrow"
                products={scan.eyebrow_products ?? []}
                scanId={scan.scan_id}
              />
            )}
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
