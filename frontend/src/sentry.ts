// Sentry 에러 모니터링 (프론트, P0-E). VITE_SENTRY_DSN 이 있을 때만, PROD 빌드에서만 활성.
// 없으면(개발/미설정) 전부 no-op — GA/Supabase/Turnstile과 동일한 폴백 기조.
//
// A5/#9: 셀피 이미지(base64)·연락처·토큰·device id·평문 IP 가 Sentry 이벤트에 절대 실리지 않게
// 두 겹으로 막는다 — (1) sendDefaultPii=false 로 IP/쿠키 기본 미전송, (2) beforeSend=scrubEvent 로
// 요청 body·쿠키·민감 헤더·IP 를 한 번 더 방어적으로 제거. 백엔드 app/observability.py 와 동일 기조.
import * as Sentry from "@sentry/react";

const DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;
const ENABLED = !!DSN && import.meta.env.PROD;

// 이벤트에서 무조건 떼는 헤더(소문자 비교). device id/캡차 토큰/인증/쿠키/anon 키.
const SENSITIVE_HEADERS = [
  "authorization",
  "apikey",
  "cookie",
  "x-device-id",
  "x-captcha-token",
];

// scrubEvent 가 다루는 이벤트의 최소 구조(테스트에서 Sentry 타입 import 불필요하도록 느슨하게).
type LooseEvent = {
  request?: { data?: unknown; cookies?: unknown; headers?: Record<string, unknown> };
  user?: { ip_address?: unknown };
};

// beforeSend 훅: 요청 body(셀피 base64 가능)·쿠키·민감 헤더·클라이언트 IP 를 이벤트에서 제거(A5).
// 순수 함수(dict→dict) — Sentry import 없이 단위 테스트 가능. url/method/UA 등 안전한 메타는 남긴다.
export function scrubEvent<T extends LooseEvent>(event: T): T {
  const req = event.request;
  if (req) {
    delete req.data; // 셀피 base64 가 body 로 실릴 여지 차단
    delete req.cookies;
    if (req.headers) {
      for (const name of Object.keys(req.headers)) {
        if (SENSITIVE_HEADERS.includes(name.toLowerCase())) delete req.headers[name];
      }
    }
  }
  if (event.user) delete event.user.ip_address;
  return event;
}

// DSN 이 있고 PROD 면 Sentry 초기화. 그 외(개발/미설정)는 즉시 no-op(앱 안 막힘).
export function initSentry() {
  if (!ENABLED) return;
  Sentry.init({
    dsn: DSN,
    environment: import.meta.env.MODE,
    sendDefaultPii: false, // IP/쿠키 기본 미전송
    beforeSend: (event) => scrubEvent(event),
    tracesSampleRate: 0, // 에러만 — 성능 트레이싱 비용 0
  });
}
