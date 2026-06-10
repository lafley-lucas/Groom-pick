import { useNavigate } from "react-router-dom";
import { Screen, Head, Body, Notice, Kicker, PrimaryButton } from "../ui";
import { copy } from "../copy";

// S-Reject (§9.1 row 1). is_face_visible=false. NO score is shown (nothing was read).
// The user needs a real front-facing selfie. #10 is restated: face only, never below the
// neck — this is an analysis-adjacent screen so the hard line must be visible.
export default function Reject() {
  const navigate = useNavigate();
  return (
    <Screen>
      <Kicker>GROOM·PICK</Kicker>
      <Head>{copy.reject.head}</Head>
      <Body>{copy.reject.sub}</Body>
      {/* #10 hard line — always visible here. */}
      <Notice tone="warn">{copy.reject.faceOnly}</Notice>
      <PrimaryButton onClick={() => navigate("/capture")}>
        {copy.reject.retake}
      </PrimaryButton>
    </Screen>
  );
}
