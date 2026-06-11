// Google Analytics 4. 측정 ID(VITE_GA_ID, 예: G-XXXXXXXXXX)가 있을 때만 로드한다.
// 없으면(개발/미설정) 전부 no-op — Supabase/Turnstile과 동일한 폴백 기조.
// dev에선 ID가 있어도 전송하지 않는다(PROD 빌드에서만). Vercel Web Analytics와는 별개로 공존한다.

const GA_ID = import.meta.env.VITE_GA_ID as string | undefined;
const ENABLED = !!GA_ID && import.meta.env.PROD;

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag: (...args: unknown[]) => void;
  }
}

let booted = false;

// gtag.js 스크립트를 1회 주입하고 기본 설정을 건다. SPA라 자동 page_view는 끄고(send_page_view:false)
// 라우트 변경 시 trackPageview()로 수동 전송한다(중복 집계 방지).
export function initGA() {
  if (!ENABLED || booted) return;
  booted = true;

  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(s);

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // gtag는 인자를 그대로 dataLayer에 push 하는 규약(arguments 사용 필수).
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", GA_ID, { send_page_view: false });
}

export function trackPageview(path: string) {
  if (!ENABLED || !booted) return;
  window.gtag("event", "page_view", {
    page_path: path,
    page_location: window.location.origin + path,
  });
}
