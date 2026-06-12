import { describe, expect, it, afterEach } from "vitest";
import {
  isInAppBrowser,
  isIOS,
  isKakaoInApp,
  isOtherInApp,
  openExternalFromKakao,
} from "./inAppBrowser";

// UA 문자열만 바꿔가며 감지 분기를 검증한다(권한/네트워크 0). navigator.userAgent는 read-only라
// defineProperty로 케이스마다 덮어쓴다.
function setUA(value: string) {
  Object.defineProperty(navigator, "userAgent", { value, configurable: true });
}

const IOS_KAKAO =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.5.0";
const ANDROID_KAKAO =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120 Mobile Safari/537.36 KAKAOTALK";
const IOS_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0";

afterEach(() => {
  // 케이스 간 누수 방지 — 평범한 데스크톱 UA로 되돌린다.
  setUA("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36");
});

describe("inAppBrowser detection", () => {
  it("detects KakaoTalk in-app on iOS and Android", () => {
    setUA(IOS_KAKAO);
    expect(isKakaoInApp()).toBe(true);
    expect(isInAppBrowser()).toBe(true);
    setUA(ANDROID_KAKAO);
    expect(isKakaoInApp()).toBe(true);
  });

  it("does NOT flag a normal mobile Safari as in-app", () => {
    setUA(IOS_SAFARI);
    expect(isKakaoInApp()).toBe(false);
    expect(isOtherInApp()).toBe(false);
    expect(isInAppBrowser()).toBe(false);
  });

  it("flags other in-app browsers (Instagram) but not as Kakao", () => {
    setUA(INSTAGRAM);
    expect(isKakaoInApp()).toBe(false);
    expect(isOtherInApp()).toBe(true);
    expect(isInAppBrowser()).toBe(true);
  });

  it("detects iOS from iPhone UA", () => {
    setUA(IOS_KAKAO);
    expect(isIOS()).toBe(true);
    setUA("Mozilla/5.0 (Windows NT 10.0) Chrome/120");
    expect(isIOS()).toBe(false);
  });

  it("openExternalFromKakao navigates to the kakao openExternal scheme with the encoded url", () => {
    const url = "https://groom-pick.vercel.app/capture?a=b";
    // window.location.href 할당을 가로채 호출 인자를 검증(jsdom은 실제 네비게이션을 막는다).
    let assigned = "";
    Object.defineProperty(window, "location", {
      value: { get href() { return ""; }, set href(v: string) { assigned = v; } },
      configurable: true,
    });
    openExternalFromKakao(url);
    expect(assigned).toBe("kakaotalk://web/openExternal?url=" + encodeURIComponent(url));
  });
});
