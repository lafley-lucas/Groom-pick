import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker } from "../ui";
import { copy } from "../copy";
import AxisResults from "./AxisResults";
import ResultActions from "./ResultActions";
import LocalBeforeAfter from "./LocalBeforeAfter";

// S-Rescan-Hold (§9.1 row 5). The lighting differed from the last scan, so an honest
// before/after isn't possible yet — we HOLD the comparison rather than show a misleading
// delta (#6: only truthful comparison with the past self). The current read is still shown.
export default function RescanHold({
  scan,
  checkAxis,
}: {
  scan: ScanResponse;
  checkAxis?: string;
}) {
  return (
    <Screen>
      <Kicker>GROOM·PICK</Kicker>
      {/* comparison-held badge */}
      <Notice tone="warn">⏸ {copy.rescanHold.badge}</Notice>
      <Head>{copy.rescanHold.head}</Head>
      <Body>{copy.rescanHold.sub}</Body>

      {/* 비교는 보류해도 '현재 읽기'는 보여준다 — 두 축 추천(눈썹 추천템 / 피부 B-full) 그대로. */}
      <AxisResults scan={scan} />

      {/* #3: '관리한 축 확인'으로 들어온 경우에만 전/후 노출(다른 조명이라 단계 비교는 보류해도 사진은 가능). */}
      {checkAxis && <LocalBeforeAfter axisLabel={copy.resultCommon.axisName[checkAxis as "eyebrow" | "skin"]} />}

      {/* 공통 하단 네비: 이대로 진행하기(/picks) · 다시 찍기 · 홈으로. */}
      <ResultActions scan={scan} />
    </Screen>
  );
}
