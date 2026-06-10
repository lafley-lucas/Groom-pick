import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { classifyError, HttpError, postScan } from "./api";

// F2.4 error taxonomy unit tests. classifyError maps the HTTP status to a specific cause so the
// UI can show a distinct screen (한도초과/과부하/사진문제) instead of a generic "다시 찍기" loop:
//   - 429 -> "rate_limited"  (하루 한도)
//   - 503 -> "overloaded"    (일시 과부하/비용캡)
//   - 413/400 -> "too_big"   (사진 크기/형식)
//   - other HttpError (e.g. 502) -> "engine"
//   - non-HttpError (fetch reject) -> "network"
// The timeout case is resolved by the CALLER from the abort signal BEFORE classifyError runs.
//
// A5: none of these paths read or surface the request body / image — HttpError carries only
// the path + status, and classifyError inspects the error SHAPE, never any payload.
describe("classifyError (F2.4)", () => {
  it("maps HTTP status to a specific cause", () => {
    expect(classifyError(new HttpError("/api/scan", 429))).toBe("rate_limited");
    expect(classifyError(new HttpError("/api/scan", 503))).toBe("overloaded");
    expect(classifyError(new HttpError("/api/scan", 413))).toBe("too_big");
    expect(classifyError(new HttpError("/api/scan", 400))).toBe("too_big");
    // 502 engine hard failures (Vision/Parse/Schema) -> generic engine.
    expect(classifyError(new HttpError("/api/scan", 502))).toBe("engine");
  });

  it("maps a fetch reject (no HTTP response) to 'network'", () => {
    expect(classifyError(new TypeError("Failed to fetch"))).toBe("network");
    expect(classifyError(new Error("connection reset"))).toBe("network");
    expect(classifyError("anything non-HttpError")).toBe("network");
  });

  it("HttpError message carries only path + status — never the request body (A5)", () => {
    const err = new HttpError("/api/scan", 502);
    expect(err.message).toBe("request failed: /api/scan 502");
    // Defense in depth: the serialized error must not leak base64-looking image payload.
    expect(JSON.stringify({ msg: err.message, name: err.name })).not.toMatch(/base64|image/i);
  });
});

describe("postScan signal pass-through (F2.4)", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("forwards opts.signal into the fetch call (so the 20s abort can cancel it)", async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ branch: "S-First", scan_id: "s1" }),
    });
    const controller = new AbortController();
    await postScan("b64", "image/jpeg", { signal: controller.signal });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBe(controller.signal);
    // A5: the image rides in the body only — never in the URL/path.
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).not.toMatch(/b64/);
  });

  it("a non-2xx response throws an HttpError (classified as 'engine')", async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({ ok: false, status: 502, json: async () => ({}) });
    await expect(postScan("b64", "image/jpeg")).rejects.toBeInstanceOf(HttpError);
  });

  it("works with the legacy two-arg call shape (no signal) — no regression", async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ branch: "S-First", scan_id: "s1" }),
    });
    await expect(postScan("b64", "image/jpeg")).resolves.toMatchObject({ branch: "S-First" });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeUndefined();
  });

  it("forwards a Turnstile token as captcha_token in the body (G3)", async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ branch: "S-First", scan_id: "s1" }),
    });
    await postScan("b64", "image/jpeg", { captchaToken: "ts-token-xyz" });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(init.body as string);
    expect(body.captcha_token).toBe("ts-token-xyz");
  });

  it("omits captcha_token entirely when no token is supplied (dev/noop)", async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ branch: "S-First", scan_id: "s1" }),
    });
    await postScan("b64", "image/jpeg");
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(init.body as string);
    expect("captcha_token" in body).toBe(false);
  });
});
