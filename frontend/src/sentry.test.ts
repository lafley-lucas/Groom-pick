import { describe, it, expect } from "vitest";
import { scrubEvent, isInAppBrowserNoise } from "./sentry";

// A5/#9: Sentry 이벤트에 셀피·연락처·토큰·IP 가 절대 실리면 안 된다. scrubEvent 가 그 방어선.
describe("scrubEvent (A5)", () => {
  it("strips request body, cookies, sensitive headers, and user IP", () => {
    const e = scrubEvent({
      request: {
        data: "data:image/jpeg;base64,AAAAfake", // 셀피 유사 payload
        cookies: "sid=abc",
        headers: {
          Authorization: "Bearer secret",
          apikey: "sb_publishable_xxx",
          "X-Device-Id": "dev-1",
          "User-Agent": "UA", // 안전 메타 — 유지돼야 함
          "Content-Type": "application/json",
        },
      },
      user: { ip_address: "1.2.3.4" },
    });

    expect(e.request?.data).toBeUndefined();
    expect(e.request?.cookies).toBeUndefined();
    expect(e.request?.headers).not.toHaveProperty("Authorization");
    expect(e.request?.headers).not.toHaveProperty("apikey");
    expect(e.request?.headers).not.toHaveProperty("X-Device-Id");
    expect(e.request?.headers).toHaveProperty("User-Agent"); // 디버깅용 안전 메타는 남김
    expect(e.user?.ip_address).toBeUndefined();
  });

  it("is a no-op on an event with no request/user", () => {
    expect(scrubEvent({})).toEqual({});
  });
});

// 인앱브라우저(IAB) 계측 노이즈는 우리 코드가 아니므로 Sentry 전송 전 드롭한다.
describe("isInAppBrowserNoise", () => {
  it("flags the Instagram IAB keyboard-logging error by message", () => {
    expect(
      isInAppBrowserNoise({
        exception: {
          values: [{ value: "Error invoking enableDidUserTypeOnKeyboardLogging: Java object is gone" }],
        },
      }),
    ).toBe(true);
  });

  it("flags errors whose stack frames come from an iabjs:// injected script", () => {
    expect(
      isInAppBrowserNoise({
        exception: {
          values: [
            { value: "some error", stacktrace: { frames: [{ filename: "iabjs://navigation_performance_logger_android" }] } },
          ],
        },
      }),
    ).toBe(true);
  });

  // iOS Instagram 변종(GROOMPICK-FRONTEND-3): 인앱 계측 스크립트가 문서에 인라인돼 filename 은
  // 우리 페이지 URL 로 찍히고 iabjs:// 가 안 보인다. 대신 값에 window.webkit.messageHandlers 가,
  // 프레임 함수명에 sendDataToNative/sendPageHideMessage 가 남아 이걸로 식별한다.
  it("flags the iOS Instagram webkit.messageHandlers error by message", () => {
    expect(
      isInAppBrowserNoise({
        exception: {
          values: [
            { value: "TypeError: undefined is not an object (evaluating 'window.webkit.messageHandlers')" },
          ],
        },
      }),
    ).toBe(true);
  });

  it("flags the iOS Instagram error by injected function name in frames", () => {
    expect(
      isInAppBrowserNoise({
        exception: {
          values: [
            {
              value: "TypeError: undefined is not an object",
              stacktrace: {
                frames: [
                  { filename: "https://groompick.vercel.app/", function: "sendPageHideMessage" },
                  { filename: "https://groompick.vercel.app/", function: "sendDataToNative" },
                ],
              },
            },
          ],
        },
      }),
    ).toBe(true);
  });

  it("does not flag a normal app error", () => {
    expect(
      isInAppBrowserNoise({
        exception: {
          values: [{ value: "TypeError: cannot read properties of undefined", stacktrace: { frames: [{ filename: "app://index.js" }] } }],
        },
      }),
    ).toBe(false);
  });

  it("is safe on an event with no exception", () => {
    expect(isInAppBrowserNoise({})).toBe(false);
  });
});
