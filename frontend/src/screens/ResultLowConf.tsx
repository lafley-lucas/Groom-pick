import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker } from "../ui";
import { copy } from "../copy";
import AxisResults from "./AxisResults";
import ResultActions from "./ResultActions";
import LocalBeforeAfter from "./LocalBeforeAfter";

// S-LowConf (§9.1 row 2). A candor badge tells the user the read may be less accurate
// (lighting/occlusion), offers a retake for a better read, but ALSO lets them proceed
// as-is (the result was still computed). Additive tone, no blame (#4).
export default function ResultLowConf({
  scan,
  checkAxis,
}: {
  scan: ScanResponse;
  checkAxis?: string;
}) {
  return (
    <Screen>
      <Kicker>GROOM·PICK</Kicker>
      {/* candor badge (CP-COPY-4): 깨지던 🏷 글리프 제거, 라벨은 '정확도 안내'. */}
      <Notice tone="warn">{copy.resultLowConf.badge}</Notice>
      <Head>{copy.resultLowConf.head}</Head>
      <Body>{copy.resultLowConf.sub}</Body>
      <Notice>{copy.resultLowConf.retakeHook}</Notice>

      {/* 저조도여도 결과는 계산됨 — 두 축 모두 추천(눈썹 추천템 / 피부 B-full)을 그대로 보여준다.
          candor 배지로 "재촬영하면 더 정확"만 덧붙일 뿐, 추천 경험을 통째로 숨기지 않는다. */}
      <AxisResults scan={scan} />

      {/* #3: '관리한 축 확인'으로 들어온 경우에만 전/후 노출(기기에만 저장, 2장 있을 때만). */}
      {checkAxis && <LocalBeforeAfter axisLabel={copy.resultCommon.axisName[checkAxis as "eyebrow" | "skin"]} />}

      {/* 공통 하단 네비: 이대로 진행하기(/picks) · 다시 찍기 · 홈으로. */}
      <ResultActions scan={scan} />
    </Screen>
  );
}
