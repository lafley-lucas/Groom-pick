import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker } from "../ui";
import { copy } from "../copy";
import AxisResults from "./AxisResults";
import ResultActions from "./ResultActions";
import LocalBeforeAfter from "./LocalBeforeAfter";

// S-Rescan-Hold (§9.1 row 5). The lighting differed from the last scan, so an honest
// before/after isn't possible yet — we HOLD the comparison rather than show a misleading
// delta (#6: only truthful comparison with the past self). The current read is still shown.
export default function RescanHold({ scan }: { scan: ScanResponse }) {
  return (
    <Screen>
      <Kicker>NEWLOOK</Kicker>
      {/* comparison-held badge */}
      <Notice tone="warn">⏸ {copy.rescanHold.badge}</Notice>
      <Head>{copy.rescanHold.head}</Head>
      <Body>{copy.rescanHold.sub}</Body>

      {/* 비교는 보류해도 '현재 읽기'는 보여준다 — 두 축 추천(눈썹 추천템 / 피부 B-full) 그대로. */}
      <AxisResults scan={scan} />

      {/* 다른 조명이라 단계 비교는 보류해도, 전/후 사진은 보여준다(기기에만, 2장 있을 때만). */}
      <LocalBeforeAfter />

      {/* 공통 하단 네비: 이대로 진행하기(/picks) · 다시 찍기 · 홈으로. */}
      <ResultActions scan={scan} />
    </Screen>
  );
}
