import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";
import App from "./App";
import { GAListener } from "./GAListener";
import { initSentry } from "./sentry";
import "./tokens.css";

// Sentry 에러 모니터링(P0-E): 렌더 전에 초기화해 가장 이른 에러부터 잡는다. DSN 없으면 no-op.
// A5: 셀피·연락처·토큰·IP 미전송(sendDefaultPii=false + beforeSend 스크럽, sentry.ts 참고).
initSentry();

// Vercel Web Analytics(#2): 방문자·페이지뷰·유입경로(referrer) 집계. 쿠키 없음·개인 추적 없음
// (우리 #9/A5 무이미지·프라이버시 기조와 일치). dev에선 no-op, prod(Vercel)에서만 전송된다.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <GAListener />
      <App />
      <Analytics />
    </BrowserRouter>
  </StrictMode>,
);
