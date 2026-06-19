import { Route, Routes } from "react-router-dom";
import InAppBrowserBanner from "./screens/InAppBrowserBanner";
import Intro from "./screens/Intro";
import { TabShell } from "./screens/TabShell";
import Home from "./screens/Home";
import Profile from "./screens/Profile";
import IntakeSurvey from "./screens/IntakeSurvey";
import IntakeChoice from "./screens/IntakeChoice";
import TroubleReport from "./screens/TroubleReport";
import Capture from "./screens/Capture";
import Analyzing from "./screens/Analyzing";
import Result from "./screens/Result";
import ScanError from "./screens/ScanError";
import { Quest } from "./screens/Quest";
import GuideView from "./screens/GuideView";
import RecommendSummary from "./screens/RecommendSummary";
import Routine from "./screens/Routine";
import SkinTypeTest from "./screens/SkinTypeTest";
import SkinReport from "./screens/SkinReport";
import SkinAnalysis from "./screens/SkinAnalysis";
import Progress from "./screens/Progress";
import ShareCard from "./screens/ShareCard";

// 3탭 셸(홈/기록/프로필)은 하단 탭과 함께. 인테이크·스캔·결과 플로우는 풀스크린.
// 입구는 축-먼저 퍼널(/start → /intake/:axis): 모든 길이 결국 셀피로 funnel(불변식).
// 서버 branch가 권위 — /result 가 분기별 화면을 렌더(클라는 재계산 안 함).
export default function App() {
  return (
    <>
      {/* 디자인 리프레시: 첫 방문 인트로 / 세션 첫 진입 스플래시(어느 라우트로 들어와도). */}
      <Intro />
      {/* TASK 1: 카톡 등 인앱 브라우저에서만 뜨는 외부-브라우저 유도 배너(모든 라우트 공통). */}
      <InAppBrowserBanner />
      <Routes>
      {/* 메인 3탭 (하단 셸) */}
      <Route path="/" element={<TabShell><Home /></TabShell>} />
      <Route path="/progress" element={<TabShell><Progress /></TabShell>} />
      <Route path="/profile" element={<TabShell><Profile /></TabShell>} />

      {/* 방향 전환: /start = 통합 설문(피부타입3+그루밍2) → /trouble → 셀피. 모든 길은 사진으로(불변식).
          축 선택(IntakeStart)/입구 선택(IntakeChoice)은 메인 흐름에서 분리 — /intake/:axis 는 딥링크
          호환용으로만 남긴다. 피부 축은 셀카 직전 /trouble 자가보고 경유. */}
      <Route path="/start" element={<IntakeSurvey />} />
      <Route path="/report" element={<SkinReport />} />
      <Route path="/intake/:axis" element={<IntakeChoice />} />
      <Route path="/trouble" element={<TroubleReport />} />

      {/* 스캔/결과 플로우 (풀스크린, 탭바 없음) */}
      <Route path="/capture" element={<Capture />} />
      <Route path="/analyzing" element={<Analyzing />} />
      <Route path="/result" element={<Result />} />
      <Route path="/scan-error" element={<ScanError />} />
      <Route path="/quest" element={<Quest />} />
      <Route path="/guide/:axis" element={<GuideView />} />
      <Route path="/picks" element={<RecommendSummary />} />
      <Route path="/routine" element={<Routine />} />
      {/* 피부타입 테스트(핸드오프 PART B) — 3문항 설문·서버 결정론 판정·무사진 루틴(CP-SKIN-4). */}
      <Route path="/skin-type" element={<SkinTypeTest />} />
      {/* 64문항 바우만 정밀 피부 유형 리포트(spec 2026-06-19) — 무사진 설문 완결. */}
      <Route path="/skin-analysis" element={<SkinAnalysis />} />
      <Route path="/share" element={<ShareCard />} />
      </Routes>
    </>
  );
}
