// In-app browser (인앱 브라우저) 감지 — TASK 1/A.
//
// 왜 필요한가: 카카오톡 등 메신저의 인앱 브라우저는 iOS에선 WKWebView로 동작하는데, 카메라
// (getUserMedia) 직접 접근이 막히거나 권한 프롬프트가 안 뜨고, 일부 버전에선 <input type=file>
// 시트까지 절단되는 사례가 있다. 셀피 업로드가 핵심 기능이라, 인앱이면 외부 브라우저(Safari/Chrome)
// 로 빠지도록 안내·유도한다. 감지는 순수 UA 문자열 기반(권한·네트워크 0) — SSR/테스트 안전하게
// navigator가 없으면 전부 false로 떨어진다.

function ua(): string {
  if (typeof navigator === "undefined") return "";
  return navigator.userAgent || "";
}

// 카카오톡 인앱: UA에 "KAKAOTALK"이 들어간다(iOS/안드로이드 공통).
export function isKakaoInApp(): boolean {
  return /KAKAOTALK/i.test(ua());
}

// 그 외 흔한 한국 사용자 인앱 브라우저들(네이버앱·인스타·페북·라인). 카톡만큼 치명적이진 않지만
// 같은 WKWebView 제약을 공유할 수 있어 함께 안내 대상에 넣는다.
export function isOtherInApp(): boolean {
  const s = ua();
  // FBAN/FBAV: Facebook, Instagram: 인스타, NAVER/inapp: 네이버앱, Line: 라인.
  return /\bFBAN\b|\bFBAV\b|Instagram|NAVER\(inapp|\bLine\//i.test(s);
}

export function isInAppBrowser(): boolean {
  return isKakaoInApp() || isOtherInApp();
}

export function isIOS(): boolean {
  const s = ua();
  // iPadOS 13+는 데스크톱 UA로 위장하므로 터치 매킨토시도 iOS로 본다.
  if (/iPhone|iPad|iPod/i.test(s)) return true;
  return /Macintosh/i.test(s) && typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) > 1;
}

// 카카오톡 전용 외부 브라우저 열기 스킴. 카톡 인앱에서만 동작이 보장된다(다른 인앱은 무시될 수 있어
// 배너 안내가 항상 fallback). 호출 측에서 현재 URL을 넘긴다.
export function openExternalFromKakao(href: string): void {
  if (typeof window === "undefined") return;
  // kakaotalk://web/openExternal?url=<encoded> — 카톡이 시스템 기본 브라우저로 현재 URL을 다시 연다.
  window.location.href =
    "kakaotalk://web/openExternal?url=" + encodeURIComponent(href);
}
