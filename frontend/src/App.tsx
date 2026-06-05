import { Route, Routes } from "react-router-dom";
import SMode from "./screens/SMode";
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

// STAGE 2 steps ③+④ — onboarding (§9-A) + capture + result branching (§9.1). The single
// /result route renders whichever screen the SERVER's branch names (server is authoritative).
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<SMode />} />
      <Route path="/method" element={<MethodChoice />} />
      <Route path="/intake" element={<Intake />} />
      <Route path="/capture" element={<Capture />} />
      <Route path="/analyzing" element={<Analyzing />} />
      <Route path="/result" element={<Result />} />
      <Route path="/scan-error" element={<ScanError />} />
      <Route path="/quest" element={<Quest />} />
      <Route path="/routine" element={<Routine />} />
      <Route path="/progress" element={<Progress />} />
      <Route path="/share" element={<ShareCard />} />
      <Route path="/browse" element={<BrowseStub />} />
    </Routes>
  );
}
