import { describe, it, expect } from "vitest";
import { scrubEvent } from "./sentry";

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
