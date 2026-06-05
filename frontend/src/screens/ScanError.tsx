import { Navigate, useLocation, useNavigate } from "react-router-dom";
import type { ScanErrorKind } from "../api";
import { Screen, Head, Body, Kicker, PrimaryButton } from "../ui";
import { copy } from "../copy";

// Scan error screen (F2.3/F2.4). Renders one of three throwing failures — network / engine /
// timeout — each with its own copy and CTA. is_face_visible:false is NOT here: the server
// returns it as the S-Reject branch (a 200), handled by /result -> Reject.tsx.
//
// EVERY error recovers via a retake (no dead end, §9-A). The image was already discarded
// (#9/A5), so even "network" can't re-send the old bytes — the only honest recovery is a
// fresh capture, so all three CTAs route to /capture. Additive, blame-free tone (#4): the
// user did nothing wrong. NO image/base64 is read or rendered here (A5) — the kind is the
// only thing passed via router state.
export function ScanErrorView({ kind }: { kind: ScanErrorKind }) {
  const navigate = useNavigate();
  const c = copy.scanError[kind];
  return (
    <Screen>
      <Kicker>{copy.scanError.kicker}</Kicker>
      <Head>{c.head}</Head>
      <Body>{c.sub}</Body>
      {/* No dead end — recovery is always a fresh capture (#9: old image already discarded). */}
      <PrimaryButton onClick={() => navigate("/capture")}>{c.cta}</PrimaryButton>
    </Screen>
  );
}

const VALID_KINDS: ScanErrorKind[] = ["network", "engine", "timeout"];

export default function ScanError() {
  const location = useLocation();
  const kind = (location.state as { kind?: ScanErrorKind } | null)?.kind;
  // Direct navigation / refresh with no kind -> back to capture (never a blank dead end).
  if (!kind || !VALID_KINDS.includes(kind)) return <Navigate to="/capture" replace />;
  return <ScanErrorView kind={kind} />;
}
