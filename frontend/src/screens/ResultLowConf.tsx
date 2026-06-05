import { useNavigate } from "react-router-dom";
import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker, PrimaryButton, LinkButton } from "../ui";
import { copy } from "../copy";
import { AxisList } from "./axisList";

// S-LowConf (§9.1 row 2). A candor badge tells the user the read may be less accurate
// (lighting/occlusion), offers a retake for a better read, but ALSO lets them proceed
// as-is (the result was still computed). Additive tone, no blame (#4).
export default function ResultLowConf({ scan }: { scan: ScanResponse }) {
  const navigate = useNavigate();
  return (
    <Screen>
      <Kicker>NEWLOOK</Kicker>
      {/* candor badge */}
      <Notice tone="warn">🏷 {copy.resultLowConf.badge}</Notice>
      <Head>{copy.resultLowConf.head}</Head>
      <Body>{copy.resultLowConf.sub}</Body>
      <Notice>{copy.resultLowConf.retakeHook}</Notice>

      <AxisList axes={scan.axes} />

      {/* retake = a fresh scan (better read) -> /capture. proceed = accept this read as-is and
          go to the first quest + recommendations (/quest), NOT back to the camera. scan state
          is forwarded for the quest's opt-in F3 marker detail (#9: scores only, no image). */}
      <PrimaryButton onClick={() => navigate("/capture")}>
        {copy.resultLowConf.retake}
      </PrimaryButton>
      <LinkButton onClick={() => navigate("/quest", { state: { scan } })}>
        {copy.resultLowConf.proceed}
      </LinkButton>
    </Screen>
  );
}
