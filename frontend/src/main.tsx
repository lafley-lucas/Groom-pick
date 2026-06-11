import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";
import App from "./App";
import { GAListener } from "./GAListener";
import "./tokens.css";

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
