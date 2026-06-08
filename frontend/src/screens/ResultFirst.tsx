import { useEffect, useState } from "react";
import type { ScanResponse } from "../api";
import { Screen, Head, Body, Notice, Kicker } from "../ui";
import { copy } from "../copy";
import { supabase } from "../supabase";
import { linkKakaoSession } from "../auth";
import AxisResults from "./AxisResults";
import ResultActions from "./ResultActions";
import FeltFeedback from "./FeltFeedback";
import LoginGate from "./LoginGate";

// S-First (§6.1, M5). The headline is the START + the first quest CTA — NEVER a big
// absolute score (that lives only on /progress, §6.3). If the overall band is "start"
// (0–54) we reframe it as growth potential, never a deficiency (#4).
//
// (S-Rescan-Valid now has its own rich before/after screen — ResultRescan, step ⑥.)
export default function ResultFirst({ scan }: { scan: ScanResponse }) {
  const isStartBand = scan.overall_band_label_key === "start";

  // 결정: 첫 분석은 결과를 보기 전 로그인 게이트. supabase 키가 없으면 게이트 없이 결과(앱 안 막음).
  // null=세션 확인 중, true=로그인됨, false=비로그인. 로그인 왕복 후 돌아오면 계정도 연결한다.
  const [loggedIn, setLoggedIn] = useState<boolean | null>(supabase ? null : true);
  const [skipped, setSkipped] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      const yes = !!data.session;
      setLoggedIn(yes);
      if (yes) void linkKakaoSession(); // 로그인 상태로 돌아왔으면 기기→계정 연결
    });
  }, []);

  if (loggedIn === null) return null; // 세션 확인 중 — 게이트/결과 깜빡임 방지
  if (!loggedIn && !skipped) return <LoginGate scan={scan} onSkip={() => setSkipped(true)} />;

  return (
    <Screen>
      <Kicker>{copy.resultFirst.kicker}</Kicker>
      <Head>{copy.resultFirst.head}</Head>
      <Body>{copy.resultFirst.sub}</Body>

      {isStartBand && <Notice>{copy.resultFirst.startReframe}</Notice>}
      {scan.overall_note && <Body>{scan.overall_note}</Body>}

      {/* 두 축(눈썹/피부)을 같은 형태로: 헤더(밴드칩)+관찰+추천. 절대점수 비노출(M5). */}
      <AxisResults scan={scan} />

      {/* ⑨ felt-accuracy feedback (C1) — rates OUR analysis, not the user (#1/#3). */}
      <FeltFeedback scanId={scan.scan_id} />

      {/* 공통 하단 네비: 이대로 진행하기(/picks) · 다시 찍기 · 홈으로. */}
      <ResultActions scan={scan} />

      {/* #6: comparison only with past self; friend-share OFF by default. */}
      <Notice>{copy.resultFirst.shareOffNote}</Notice>
    </Screen>
  );
}
