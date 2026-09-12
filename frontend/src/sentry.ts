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

// beforeSend 가 드롭 판정에 보는 예외 구조(느슨하게). Sentry 타입 import 없이 테스트 가능.
type LooseErrorEvent = {
  exception?: {
    values?: { value?: string; stacktrace?: { frames?: { filename?: string; function?: string }[] } }[];
  };
};

// Instagram/Facebook 등 인앱브라우저(IAB)가 페이지에 주입하는 계측 스크립트에서 나는 에러는 우리
// 코드가 아니고 고칠 수도 없다. Sentry 로 보내지 않아 대시보드 노이즈를 근본 차단한다.
//
// 값(메시지)로 잡는 시그니처:
//  - enableDidUserTypeOnKeyboardLogging / Java object is gone: 안드로이드 IAB 키보드 로깅
//    (앱이 WebView 이탈 시 네이티브 객체를 먼저 정리해 발생).
//  - window.webkit.messageHandlers: iOS(WKWebView) Meta IAB 가 pagehide 때 네이티브로 데이터를
//    보내려 참조하는 브리지(GROOMPICK-FRONTEND-3). 우리 앱은 webkit.messageHandlers 를 전혀 안 써
//    (전량 grep 확인) 이 문자열은 곧 IAB 주입 코드 확정 → 오탐 위험 없음.
const _IAB_SIGNATURES =
  /enableDidUserTypeOnKeyboardLogging|Java object is gone|window\.webkit\.messageHandlers/i;

// 스택 프레임 함수명으로 잡는 Meta IAB 주입 함수. iOS Instagram 은 계측 스크립트를 문서에 인라인해
// filename 이 iabjs:// 가 아니라 우리 페이지 URL 로 찍혀(iabjs:// 매칭이 안 먹는다) 대신 함수명이
// 그대로 남는 걸 이용한다(sendDataToNative/sendPageHideMessage 등). 우리 코드엔 없는 이름들이다.
const _IAB_FUNCTION_SIGNATURES =
  /^(sendDataToNative|sendPageHideMessage|sendPageShowMessage|sendMessageForCurrentTracking)$/;

export function isInAppBrowserNoise(event: LooseErrorEvent): boolean {
  const values = event.exception?.values ?? [];
  return values.some((v) => {
    if (v.value && _IAB_SIGNATURES.test(v.value)) return true;
    return (v.stacktrace?.frames ?? []).some(
      (f) =>
        (f.filename ?? "").includes("iabjs://") ||
        _IAB_FUNCTION_SIGNATURES.test(f.function ?? ""),
    );
  });
}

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
    beforeSend: (event) => {
      if (isInAppBrowserNoise(event)) return null; // 인앱브라우저 계측 노이즈는 드롭
      return scrubEvent(event);
    },
    tracesSampleRate: 0, // 에러만 — 성능 트레이싱 비용 0
  });
}
