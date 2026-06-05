import { describe, expect, it } from "vitest";
import {
  checkFiles,
  computeDownscale,
  meetsResolutionFloor,
  processSelfieBase64,
  MAX_LONG_EDGE,
} from "./imageGuard";

function fakeFile(name: string, type: string): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
}

describe("checkFiles", () => {
  it("rejects empty selection", () => {
    expect(checkFiles(null)).toEqual({ ok: false, reason: "empty" });
    expect(checkFiles([])).toEqual({ ok: false, reason: "empty" });
  });

  it("rejects more than one file", () => {
    const out = checkFiles([fakeFile("a.jpg", "image/jpeg"), fakeFile("b.jpg", "image/jpeg")]);
    expect(out).toEqual({ ok: false, reason: "multiple" });
  });

  it("rejects unsupported media type", () => {
    expect(checkFiles([fakeFile("a.gif", "image/gif")])).toEqual({
      ok: false,
      reason: "badFormat",
    });
    expect(checkFiles([fakeFile("a.pdf", "application/pdf")])).toEqual({
      ok: false,
      reason: "badFormat",
    });
  });

  it("accepts a single jpeg/png/webp", () => {
    expect(checkFiles([fakeFile("a.jpg", "image/jpeg")])).toEqual({
      ok: true,
      mediaType: "image/jpeg",
    });
    expect(checkFiles([fakeFile("a.png", "image/png")])).toEqual({
      ok: true,
      mediaType: "image/png",
    });
    expect(checkFiles([fakeFile("a.webp", "image/webp")])).toEqual({
      ok: true,
      mediaType: "image/webp",
    });
  });
});

describe("computeDownscale", () => {
  it("shrinks a large image so the long edge equals the ceiling", () => {
    const out = computeDownscale(4000, 3000);
    expect(Math.max(out.width, out.height)).toBe(MAX_LONG_EDGE);
    // aspect ratio preserved (4:3)
    expect(out.width).toBe(1024);
    expect(out.height).toBe(768);
  });

  it("shrinks a tall image by its (vertical) long edge", () => {
    const out = computeDownscale(1500, 3000);
    expect(out.height).toBe(MAX_LONG_EDGE);
    expect(out.width).toBe(512);
  });

  it("leaves a small image untouched (never upscales)", () => {
    expect(computeDownscale(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("rounds to whole pixels", () => {
    const out = computeDownscale(1025, 769);
    expect(Number.isInteger(out.width)).toBe(true);
    expect(Number.isInteger(out.height)).toBe(true);
  });
});

describe("meetsResolutionFloor", () => {
  it("rejects images narrower than the floor", () => {
    expect(meetsResolutionFloor(255, 400)).toBe(false);
    expect(meetsResolutionFloor(0, 400)).toBe(false);
  });
  it("rejects images shorter than the floor (height also gated)", () => {
    // A wide-but-flat sliver must NOT pass just because its width is large.
    expect(meetsResolutionFloor(300, 20)).toBe(false);
    expect(meetsResolutionFloor(1024, 255)).toBe(false);
    expect(meetsResolutionFloor(400, 0)).toBe(false);
  });
  it("accepts images at or above the floor on both edges", () => {
    expect(meetsResolutionFloor(256, 256)).toBe(true);
    expect(meetsResolutionFloor(1024, 768)).toBe(true);
  });
  it("treats exactly-at-floor on either edge as the boundary", () => {
    expect(meetsResolutionFloor(256, 255)).toBe(false); // height one below
    expect(meetsResolutionFloor(255, 256)).toBe(false); // width one below
    expect(meetsResolutionFloor(256, 256)).toBe(true); // both exactly at floor
  });
});

// The camera path funnels through the SAME guard as the file path. jsdom doesn't decode real
// image bytes (Image.onload never fires for a data URL here), so these assert the pre-decode
// rejections (media-type allow-list, empty) and that a non-decodable payload fails CLOSED with
// the coarse "tooSmallOrBroken" reason — never leaking the base64 (#9/A5).
describe("processSelfieBase64 (camera path -> shared guard)", () => {
  it("rejects a media type outside the allow-list (same allow-list as the file path)", async () => {
    const out = await processSelfieBase64("AAAA", "image/gif");
    expect(out).toEqual({ ok: false, reason: "badFormat" });
  });

  it("rejects an empty base64 string", async () => {
    expect(await processSelfieBase64("", "image/jpeg")).toEqual({
      ok: false,
      reason: "empty",
    });
  });

  it("fails closed for a non-decodable payload and never leaks the bytes (#9/A5)", async () => {
    // jsdom's <img> doesn't fire load/error for a data URL, so we stub Image to deterministically
    // FAIL the decode — asserting the guard fails CLOSED ("tooSmallOrBroken") and the coarse
    // reason never carries the base64 payload.
    const OriginalImage = globalThis.Image;
    class FailingImage {
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    // @ts-expect-error test stub
    globalThis.Image = FailingImage;
    try {
      const out = await processSelfieBase64("not-real-image-bytes", "image/jpeg");
      expect(out).toEqual({ ok: false, reason: "tooSmallOrBroken" });
      expect(JSON.stringify(out)).not.toContain("not-real-image-bytes");
    } finally {
      globalThis.Image = OriginalImage;
    }
  });
});
