import { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { ScanResponse } from "../api";
import { popScan, stashScan } from "../scanStash";
import { supabase } from "../supabase";
import { linkKakaoSession, loginWithKakao } from "../auth";
import LoginGate from "./LoginGate";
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
      // 저신뢰는 비교가 아니라 '사진 품질' 분기 — 비교와 무관하게 그대로 candor 화면.
      return <ResultLowConf scan={scan} checkAxis={checkAxis} />;
    // #1B: 비교(전/후) 화면은 '비교 퀘스트(관리한 축 확인, checkAxis)'로 들어왔을 때만 보여준다.
    // 일반 재스캔(checkAxis 없음 — 다른 축 첫 집중·평범한 다시 찍기)은 분기가 S-Rescan이어도 비교
    // 프레임 없이 fresh 결과(플랜+제품)를 보여준다. 매 스캔이 얼굴 전체(두 축)를 분석하므로
    // ResultFirst가 곧 '이번 스캔의 플랜+추천' 화면이다(첫 스캔 전용 아님).
    case "S-Rescan-Hold":
      return checkAxis ? <RescanHold scan={scan} checkAxis={checkAxis} /> : <ResultFirst scan={scan} />;
    case "S-Rescan-Valid":
      return checkAxis ? <ResultRescan scan={scan} checkAxis={checkAxis} /> : <ResultFirst scan={scan} />;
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

  // 결과 전 로그인 게이트(결정: 첫 분석은 결과를 보기 전 로그인 권유 — 분기와 무관). 기존엔 S-First
  // 화면에만 묶여 저신뢰(S-LowConf) 첫 스캔이면 안 떴다. 이제 분기 무관하게 '비로그인 + 첫 스캔(얼굴
  // 보임)'이면 게이트, 두 번째 스캔부터·로그인 유저는 바로 결과. supabase 키가 없으면 게이트 없이 결과
  // (앱 안 막음). null=세션 확인 중. 로그인 상태로 돌아오면 기기→계정 연결(linkKakaoSession).
  const [loggedIn, setLoggedIn] = useState<boolean | null>(supabase ? null : true);
  const [skipped, setSkipped] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      const yes = !!data.session;
      setLoggedIn(yes);
      if (yes) void linkKakaoSession();
    });
  }, []);

  // Direct navigation with no scan state (refresh/deep-link) -> back to capture.
  if (!scan) return <Navigate to="/capture" replace />;
  if (loggedIn === null) return null; // 세션 확인 중 — 게이트/결과 깜빡임 방지

  // 비로그인 + 첫 스캔(얼굴 보임)이면 결과 전 게이트. is_first_scan은 서버 권위(분기 무관).
  if (scan.is_face_visible && scan.is_first_scan && !loggedIn && !skipped) {
    return (
      <LoginGate
        onLogin={() => {
          stashScan(scan); // 리다이렉트 왕복 동안 결과 보존(사진 없음, #9)
          loginWithKakao("/result"); // 돌아오면 /result가 stash에서 복원
        }}
        onSkip={() => setSkipped(true)}
      />
    );
  }

  // #3: 결과화면은 '관리한 축'(완료 직후 재촬영)에서만 before/after를 띄운다.
  return pickResultScreen(scan, state?.checkAxis);
}
