import { Navigate, useLocation } from "react-router-dom";
import type { ScanResponse } from "../api";
import ResultFirst from "./ResultFirst";
import ResultRescan from "./ResultRescan";
import ResultLowConf from "./ResultLowConf";
import RescanHold from "./RescanHold";
import Reject from "./Reject";

// Single /result route. The SERVER is authoritative on the branch (§9.1): we read the
// ScanResponse passed via router state and switch the component on `scan.branch`. The
// client never re-derives the branch from scores.
//
// S-Rescan-Valid renders the rich before/after screen (step ⑥). The branch decision and
// the before/after delta are both computed server-side; the client only renders them.
export function pickResultScreen(scan: ScanResponse) {
  switch (scan.branch) {
    case "S-Reject":
      return <Reject />;
    case "S-LowConf":
      return <ResultLowConf scan={scan} />;
    case "S-Rescan-Hold":
      return <RescanHold scan={scan} />;
    case "S-Rescan-Valid":
      return <ResultRescan scan={scan} />;
    case "S-First":
    default:
      return <ResultFirst scan={scan} />;
  }
}

export default function Result() {
  const location = useLocation();
  const scan = (location.state as { scan?: ScanResponse } | null)?.scan;
  // Direct navigation with no scan state (refresh/deep-link) -> back to capture.
  if (!scan) return <Navigate to="/capture" replace />;
  return pickResultScreen(scan);
}
