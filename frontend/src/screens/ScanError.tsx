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
// 한도 초과(rate_limited)는 다시 찍어도 또 막히므로 홈으로 보낸다(재시도 악순환 방지).
// 나머지는 재촬영이 유효한 복구라 /capture로(이미지는 이미 폐기 — #9, 그래서 항상 새 촬영).
const HOME_KINDS = new Set<ScanErrorKind>(["rate_limited"]);

export function ScanErrorView({ kind }: { kind: ScanErrorKind }) {
  const navigate = useNavigate();
  const c = copy.scanError[kind];
  const to = HOME_KINDS.has(kind) ? "/" : "/capture";
  return (
    <Screen>
      <Kicker>{copy.scanError.kicker}</Kicker>
      <Head>{c.head}</Head>
      <Body>{c.sub}</Body>
      {/* No dead end — recovery is home(한도) or a fresh capture(나머지). */}
      <PrimaryButton onClick={() => navigate(to)}>{c.cta}</PrimaryButton>
    </Screen>
  );
}

const VALID_KINDS: ScanErrorKind[] = [
  "network",
  "engine",
  "timeout",
  "rate_limited",
  "overloaded",
  "too_big",
];

export default function ScanError() {
  const location = useLocation();
  const kind = (location.state as { kind?: ScanErrorKind } | null)?.kind;
  // Direct navigation / refresh with no kind -> back to capture (never a blank dead end).
  if (!kind || !VALID_KINDS.includes(kind)) return <Navigate to="/capture" replace />;
  return <ScanErrorView kind={kind} />;
}
