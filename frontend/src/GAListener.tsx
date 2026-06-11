import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { initGA, trackPageview } from "./ga";

// GA4를 부팅하고(최초 1회) 라우트가 바뀔 때마다 page_view를 전송한다.
// 렌더 출력은 없다(null). VITE_GA_ID 미설정/dev에선 내부에서 no-op.
export function GAListener() {
  const location = useLocation();
  useEffect(() => {
    initGA();
  }, []);
  useEffect(() => {
    trackPageview(location.pathname + location.search);
  }, [location.pathname, location.search]);
  return null;
}
