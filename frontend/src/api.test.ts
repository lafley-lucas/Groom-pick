import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { classifyError, HttpError, postScan } from "./api";

// F2.4 error taxonomy unit tests. classifyError must map:
//   - an HttpError (we got a non-2xx HTTP response) -> "engine"
//   - anything else that reached the catch (a fetch reject) -> "network"
// The timeout case is resolved by the CALLER from the abort signal BEFORE classifyError runs
// (covered in Capture.test.tsx), so classifyError itself only distinguishes engine vs network.
//
// A5: none of these paths read or surface the request body / image — HttpError carries only
// the path + status, and classifyError inspects the error SHAPE, never any payload.
describe("classifyError (F2.4)", () => {
  it("maps an HttpError (backend answered non-2xx) to 'engine'", () => {
    // The engine hard failures (Vision/Parse/Schema) are all 502 in backend/app/main.py; the
    // media/size/guard rejects are 4xx/5xx — all arrive here as an HttpError -> "engine".
    expect(classifyError(new HttpError("/api/scan", 502))).toBe("engine");
    expect(classifyError(new HttpError("/api/scan", 413))).toBe("engine");
    expect(classifyError(new HttpError("/api/scan", 503))).toBe("engine");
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
});
