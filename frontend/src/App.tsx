import { Route, Routes } from "react-router-dom";
import { TabShell } from "./screens/TabShell";
import Home from "./screens/Home";
import Profile from "./screens/Profile";
import MethodChoice from "./screens/MethodChoice";
import Intake from "./screens/Intake";
import Capture from "./screens/Capture";
import BrowseStub from "./screens/BrowseStub";
import Analyzing from "./screens/Analyzing";
import Result from "./screens/Result";
import ScanError from "./screens/ScanError";
import { Quest } from "./screens/Quest";
import Routine from "./screens/Routine";
import Progress from "./screens/Progress";
import ShareCard from "./screens/ShareCard";

// 3탭 셸(홈/기록/프로필)은 하단 탭과 함께, 나머지 스캔 플로우는 풀스크린.
// 서버 branch가 권위 — /result 가 분기별 화면을 렌더(클라는 재계산 안 함).
export default function App() {
  return (
    <Routes>
      {/* 메인 3탭 (하단 셸) */}
      <Route path="/" element={<TabShell><Home /></TabShell>} />
      <Route path="/progress" element={<TabShell><Progress /></TabShell>} />
      <Route path="/profile" element={<TabShell><Profile /></TabShell>} />

      {/* 스캔/결과 플로우 (풀스크린, 탭바 없음) */}
      <Route path="/capture" element={<Capture />} />
      <Route path="/analyzing" element={<Analyzing />} />
      <Route path="/result" element={<Result />} />
      <Route path="/scan-error" element={<ScanError />} />
      <Route path="/quest" element={<Quest />} />
      <Route path="/routine" element={<Routine />} />
      <Route path="/share" element={<ShareCard />} />

      {/* 레거시 입구 (Phase 2b에서 축-먼저 퍼널로 대체 예정) */}
      <Route path="/method" element={<MethodChoice />} />
      <Route path="/intake" element={<Intake />} />
      <Route path="/browse" element={<BrowseStub />} />
    </Routes>
  );
}
