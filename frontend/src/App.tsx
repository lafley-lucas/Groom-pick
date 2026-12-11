import { Navigate, Route, Routes } from "react-router-dom";
import InAppBrowserBanner from "./screens/InAppBrowserBanner";
import AuthSync from "./screens/AuthSync";
import Intro from "./screens/Intro";
import { TabShell } from "./screens/TabShell";
import Home from "./screens/Home";
import Profile from "./screens/Profile";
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
import TrackSelect from "./screens/TrackSelect";
import SurveyV2 from "./screens/SurveyV2";
import TypePicks from "./screens/TypePicks";
import Progress from "./screens/Progress";
import ShareCard from "./screens/ShareCard";
import { PHOTO_ENABLED } from "./config/photo";

// 사진 트랙 게이트(F-6): off면 라우트 진입 자체를 /test로 돌린다(딥링크 방어).
// 코드는 삭제하지 않는다 — Phase 2 사진-타입 융합 재개용 스위치.
function photoGated(el: React.ReactElement) {
  return PHOTO_ENABLED ? el : <Navigate to="/test" replace />;
}

// 3탭 셸(홈/기록/프로필)은 하단 탭과 함께. 테스트·리포트 플로우는 풀스크린.
// 투트랙 퍼널(리커트 전환 핸드오프 §B-1): 홈 → /test(트랙 선택) → /test/quick|precision →
// 서버 채점 → 공통 타입 리포트 → 링크아웃. 채점·분기 권위는 서버(클라 재계산 금지).
export default function App() {
  return (
    <>
      {/* 디자인 리프레시: 첫 방문 인트로 / 세션 첫 진입 스플래시(어느 라우트로 들어와도). */}
      <Intro />
      {/* TASK 1: 카톡 등 인앱 브라우저에서만 뜨는 외부-브라우저 유도 배너(모든 라우트 공통). */}
      <InAppBrowserBanner />
      {/* 카카오 로그인 복귀 경로 보정 + 기기→계정 연결 보장(모든 라우트 공통, 화면 없음). */}
      <AuthSync />
      <Routes>
      {/* 메인 3탭 (하단 셸) */}
      <Route path="/" element={<TabShell><Home /></TabShell>} />
      <Route path="/progress" element={<TabShell><Progress /></TabShell>} />
      <Route path="/profile" element={<TabShell><Profile /></TabShell>} />

      {/* 피부 타입 테스트 투트랙(v2 리커트) — 단일 진입점. */}
      {/* key=track: 퀵↔정밀 전환 시 인스턴스를 새로 마운트 — 이전 트랙의 리포트/답안 잔상 방지. */}
      <Route path="/test" element={<TrackSelect />} />
      <Route path="/test/quick" element={<SurveyV2 key="quick" track="quick" />} />
      <Route path="/test/precision" element={<SurveyV2 key="precision" track="precision" />} />
      {/* 타입 맞춤 추천 전용 페이지 — 리포트의 "화장품 추천받기" 버튼에서 진입(쇼핑 뷰 분리). */}
      <Route path="/test/picks" element={<TypePicks />} />

      {/* v1 설문 진입 소프트 클로즈(§6: 신규 응시는 전부 v2). 서버 v1 경로는 구버전 클라
          호환으로 살아있지만 화면 진입은 전부 /test로 모은다. /report는 기존 스태시 열람용. */}
      <Route path="/start" element={<Navigate to="/test" replace />} />
      <Route path="/skin-analysis" element={<Navigate to="/test/precision" replace />} />
      <Route path="/report" element={<SkinReport />} />
      <Route path="/intake/:axis" element={photoGated(<IntakeChoice />)} />
      <Route path="/trouble" element={photoGated(<TroubleReport />)} />

      {/* 스캔/결과 플로우 (풀스크린, 탭바 없음) — PHOTO_ENABLED 스위치 뒤(F-6). */}
      <Route path="/capture" element={photoGated(<Capture />)} />
      <Route path="/analyzing" element={photoGated(<Analyzing />)} />
      <Route path="/result" element={photoGated(<Result />)} />
      <Route path="/scan-error" element={photoGated(<ScanError />)} />
      <Route path="/quest" element={<Quest />} />
      <Route path="/guide/:axis" element={<GuideView />} />
      <Route path="/picks" element={<RecommendSummary />} />
      <Route path="/routine" element={<Routine />} />
      {/* 피부타입 테스트(핸드오프 PART B) — 3문항 설문·서버 결정론 판정·무사진 루틴(CP-SKIN-4). */}
      <Route path="/skin-type" element={<SkinTypeTest />} />
      <Route path="/share" element={<ShareCard />} />
      </Routes>
    </>
  );
}
