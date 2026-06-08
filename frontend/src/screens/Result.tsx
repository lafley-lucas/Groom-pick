import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { ScanResponse } from "../api";
import { popScan } from "../scanStash";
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
export function pickResultScreen(scan: ScanResponse, checkAxis?: string) {
  switch (scan.branch) {
    case "S-Reject":
      return <Reject />;
    case "S-LowConf":
      return <ResultLowConf scan={scan} checkAxis={checkAxis} />;
    case "S-Rescan-Hold":
      return <RescanHold scan={scan} checkAxis={checkAxis} />;
    case "S-Rescan-Valid":
      return <ResultRescan scan={scan} checkAxis={checkAxis} />;
    case "S-First":
    default:
      return <ResultFirst scan={scan} />;
  }
}

export default function Result() {
  const location = useLocation();
  const state = location.state as { scan?: ScanResponse; checkAxis?: string } | null;
  // 카카오 로그인 왕복(전체 페이지 리다이렉트) 후엔 router state가 사라지므로, 로그인 게이트가
  // sessionStorage에 잠깐 저장해둔 결과를 복원한다. 마운트 시 1회만 꺼낸다(popScan은 꺼내며 비움).
  const [scan] = useState<ScanResponse | null>(() => state?.scan ?? popScan());
  // Direct navigation with no scan state (refresh/deep-link) -> back to capture.
  if (!scan) return <Navigate to="/capture" replace />;
  // #3: 결과화면은 '관리한 축'(완료 직후 재촬영)에서만 before/after를 띄운다.
  return pickResultScreen(scan, state?.checkAxis);
}
