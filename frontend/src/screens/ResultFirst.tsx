import { useNavigate } from "react-router-dom";
import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker, PrimaryButton } from "../ui";
import { copy } from "../copy";
import { AxisList } from "./axisList";
import SkinPlanView from "./SkinPlanView";
import FeltFeedback from "./FeltFeedback";

// S-First (§6.1, M5). The headline is the START + the first quest CTA — NEVER a big
// absolute score (that lives only on /progress, §6.3). If the overall band is "start"
// (0–54) we reframe it as growth potential, never a deficiency (#4).
//
// (S-Rescan-Valid now has its own rich before/after screen — ResultRescan, step ⑥.)
export default function ResultFirst({ scan }: { scan: ScanResponse }) {
  const navigate = useNavigate();
  const isStartBand = scan.overall_band_label_key === "start";

  return (
    <Screen>
      <Kicker>{copy.resultFirst.kicker}</Kicker>
      <Head>{copy.resultFirst.head}</Head>
      <Body>{copy.resultFirst.sub}</Body>

      {isStartBand && <Notice>{copy.resultFirst.startReframe}</Notice>}
      {scan.overall_note && <Body>{scan.overall_note}</Body>}

      {/* 눈썹은 일반 카드, 피부는 B-full 5단계 플랜(있을 때). 절대점수 비노출(M5). */}
      <AxisList axes={scan.skin ? scan.axes.filter((a) => a.axis !== "skin") : scan.axes} />
      {scan.skin && <SkinPlanView plan={scan.skin} />}

      {/* ⑨ felt-accuracy feedback (C1) — rates OUR analysis, not the user (#1/#3). */}
      <FeltFeedback scanId={scan.scan_id} />

      {/* The CTA opens the FIRST QUEST + product recommendations (/quest), not the camera.
          We forward the scan as router state so the quest screen's opt-in F3 marker detail
          has the per-axis scores (#9: scores only, never an image). */}
      <PrimaryButton onClick={() => navigate("/quest", { state: { scan } })}>
        {copy.resultFirst.cta}
      </PrimaryButton>

      {/* #6: comparison only with past self; friend-share OFF by default. */}
      <Notice>{copy.resultFirst.shareOffNote}</Notice>
    </Screen>
  );
}
