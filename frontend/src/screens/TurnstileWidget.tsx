// Cloudflare Turnstile 위젯 (정식 오픈 봇 방어, G3).
//
// 동작: VITE_TURNSTILE_SITE_KEY 가 있으면 Cloudflare 스크립트를 1회 로드하고 explicit render 로
// 위젯을 띄운다. 위젯이 토큰을 발급하면 onToken(token) 콜백으로 올려보낸다 — Capture 가 이 토큰을
// 스캔 요청 body(captcha_token)에 실어 보내고, 백엔드 verify_captcha 가 siteverify 로 검증한다.
//
// 사이트키가 없으면(개발/CI) 아무것도 렌더하지 않고 onToken 도 호출하지 않는다 — 백엔드 captcha
// provider 가 noop 이라 토큰 없이도 통과하므로, 개발 흐름은 그대로다.
//
// A5: SITE 키(공개)만 프론트에 있다. siteverify 의 SECRET 은 백엔드 전용(절대 번들에 안 들어감).
import { useEffect, useRef } from "react";

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

// 모듈 단에서 한 번만 판단: 사이트키가 있으면 캡차 활성(프론트). Capture 가 버튼 게이팅에 쓴다.
export const turnstileEnabled = Boolean(SITE_KEY);

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  remove: (id: string) => void;
  reset: (id?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

// 스크립트는 앱 전체에서 1회만 로드(여러 위젯이 떠도 중복 주입 안 함).
let scriptPromise: Promise<void> | null = null;
function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("turnstile_script_load_failed"));
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export default function TurnstileWidget({
  onToken,
  hidden = false,
}: {
  onToken: (token: string | null) => void;
  // 카메라 모드에선 토큰을 이미 받은 뒤라 위젯 박스가 화면만 밀어낸다 → display:none 으로 공간을
  // 회수하되 언마운트하진 않는다(토큰 만료 자동 갱신 콜백을 살려 둬, 셔터 직전 403 을 예방).
  hidden?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  // onToken 을 ref 로 들고 effect 의존성을 비워, 부모가 매 렌더마다 새 함수를 줘도 위젯이
  // 반복 재생성되지 않게 한다(토큰 발급이 리셋되는 버그 방지).
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) return;
    let cancelled = false;

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: SITE_KEY,
          callback: (token: string) => onTokenRef.current(token),
          // 토큰 만료/에러 → 토큰을 비워 다음 캡처 전에 새로 받게(자동 갱신은 Turnstile 기본).
          "expired-callback": () => onTokenRef.current(null),
          "error-callback": () => onTokenRef.current(null),
        });
      })
      .catch(() => onTokenRef.current(null));

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // 이미 제거됐거나 스크립트 미로드 — 무시(정리 베스트에포트).
        }
        widgetIdRef.current = null;
      }
    };
  }, []);

  // 사이트키 없으면 DOM 에 아무것도 안 그린다(개발/CI no-op).
  if (!SITE_KEY) return null;
  // hidden 이면 display:none — 위젯은 마운트된 채 동작하고(토큰 자동 갱신 유지) 레이아웃 공간만 0.
  return (
    <div ref={containerRef} style={{ marginTop: hidden ? 0 : 12, display: hidden ? "none" : undefined }} />
  );
}
