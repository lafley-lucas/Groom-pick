import { useNavigate } from "react-router-dom";
import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker, PrimaryButton, LinkButton } from "../ui";
import { copy } from "../copy";
import { AxisList } from "./axisList";

// S-Rescan-Hold (§9.1 row 5). The lighting differed from the last scan, so an honest
// before/after isn't possible yet — we HOLD the comparison rather than show a misleading
// delta (#6: only truthful comparison with the past self). The current read is still shown.
export default function RescanHold({ scan }: { scan: ScanResponse }) {
  const navigate = useNavigate();
  return (
    <Screen>
      <Kicker>NEWLOOK</Kicker>
      {/* comparison-held badge */}
      <Notice tone="warn">⏸ {copy.rescanHold.badge}</Notice>
      <Head>{copy.rescanHold.head}</Head>
      <Body>{copy.rescanHold.sub}</Body>

      <AxisList axes={scan.axes} />

      {/* retake (same lighting) -> /capture for a comparable before/after. proceed = continue
          to the quest as-is (/quest), not back to the camera. scan state -> quest F3 markers. */}
      <PrimaryButton onClick={() => navigate("/capture")}>
        {copy.rescanHold.retake}
      </PrimaryButton>
      <LinkButton onClick={() => navigate("/quest", { state: { scan } })}>
        {copy.rescanHold.proceed}
      </LinkButton>
    </Screen>
  );
}
