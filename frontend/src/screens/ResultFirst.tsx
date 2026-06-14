import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker } from "../ui";
import { copy } from "../copy";
import AxisResults from "./AxisResults";
import ResultActions from "./ResultActions";
import FeltFeedback from "./FeltFeedback";
import GroomingRecap from "./GroomingRecap";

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
      {/* 글자 다이어트: 헤드 밑 sub('지금은 시작점…점수가 아니라 다음 한 걸음이 주인공') 제거. */}

      {isStartBand && <Notice>{copy.resultFirst.startReframe}</Notice>}
      {scan.overall_note && <Body>{scan.overall_note}</Body>}

      {/* 설문(피부타입+그루밍) 반영 — '물어본 걸 반영했다'는 신뢰 라인. 세션에 답 없으면 미노출. */}
      <GroomingRecap />

      {/* 두 축(눈썹/피부)을 같은 형태로: 헤더(밴드칩)+관찰+추천. 절대점수 비노출(M5). */}
      <AxisResults scan={scan} />

      {/* ⑨ felt-accuracy feedback (C1) — rates OUR analysis, not the user (#1/#3). */}
      <FeltFeedback scanId={scan.scan_id} />

      {/* 공통 하단 네비: 이대로 진행하기(/picks) · 다시 찍기 · 홈으로. */}
      <ResultActions scan={scan} />
      {/* 글자 다이어트: '친구 공유는 꺼져 있어요' 안내 문구 제거. 공유 OFF 기본값(#6) 동작은 그대로. */}
    </Screen>
  );
}
