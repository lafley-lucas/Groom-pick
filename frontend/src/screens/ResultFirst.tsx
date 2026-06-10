import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker } from "../ui";
import { copy } from "../copy";
import AxisResults from "./AxisResults";
import ResultActions from "./ResultActions";
import FeltFeedback from "./FeltFeedback";

// S-First (§6.1, M5). The headline is the START + the first quest CTA — NEVER a big
// absolute score (that lives only on /progress, §6.3). If the overall band is "start"
// (0–54) we reframe it as growth potential, never a deficiency (#4).
//
// 결과 전 로그인 게이트는 Result.tsx로 올라갔다 — 분기와 무관하게 '비로그인 + 첫 스캔'이면 게이트가
// 뜨고, 두 번째 스캔부터·로그인 유저는 바로 결과. (S-Rescan-Valid는 ResultRescan이 담당, step ⑥.)
export default function ResultFirst({ scan }: { scan: ScanResponse }) {
  const isStartBand = scan.overall_band_label_key === "start";

  return (
    <Screen>
      <Kicker>{copy.resultFirst.kicker}</Kicker>
      <Head>{copy.resultFirst.head}</Head>
      <Body>{copy.resultFirst.sub}</Body>

      {isStartBand && <Notice>{copy.resultFirst.startReframe}</Notice>}
      {scan.overall_note && <Body>{scan.overall_note}</Body>}

      {/* 두 축(눈썹/피부)을 같은 형태로: 헤더(밴드칩)+관찰+추천. 절대점수 비노출(M5). */}
      <AxisResults scan={scan} />

      {/* ⑨ felt-accuracy feedback (C1) — rates OUR analysis, not the user (#1/#3). */}
      <FeltFeedback scanId={scan.scan_id} />

      {/* 공통 하단 네비: 이대로 진행하기(/picks) · 다시 찍기 · 홈으로. */}
      <ResultActions scan={scan} />

      {/* #6: comparison only with past self; friend-share OFF by default. */}
      <Notice>{copy.resultFirst.shareOffNote}</Notice>
    </Screen>
  );
}
