import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  setCapturedImage,
  takeCapturedImage,
  clearCapturedImage,
} from "./capturedImage";

// The holder is the ONLY place the just-captured selfie bytes live for F3 marker rendering.
// These tests lock its #9 guarantees: it's pure in-memory, one-shot read-and-null, and it never
// touches any persistence sink (router state / sessionStorage / localStorage / IndexedDB).

describe("capturedImage in-memory holder (#9)", () => {
  beforeEach(() => {
    clearCapturedImage();
  });

  it("take() returns the set value then nulls it (one-shot, no lingering reference)", () => {
    setCapturedImage("AAAA");
    expect(takeCapturedImage()).toBe("AAAA");
    // second take is null — the value can't be read twice / can't linger.
    expect(takeCapturedImage()).toBeNull();
  });

  it("returns null when nothing is set (overlay degrades to marker-free, never an error)", () => {
    expect(takeCapturedImage()).toBeNull();
  });

  it("a new set() overwrites the previous value (a fresh scan never shows the old photo)", () => {
    setCapturedImage("OLD");
    setCapturedImage("NEW");
    expect(takeCapturedImage()).toBe("NEW");
  });

  it("clear() drops the value (unmount guard)", () => {
    setCapturedImage("AAAA");
    clearCapturedImage();
    expect(takeCapturedImage()).toBeNull();
  });

  it("never writes the image to sessionStorage / localStorage (#9 — pure RAM only)", () => {
    const sessionSet = vi.spyOn(Storage.prototype, "setItem");
    setCapturedImage("SECRET_IMAGE_BYTES");
    takeCapturedImage();
    clearCapturedImage();
    // the holder must NOT have persisted the image anywhere.
    expect(sessionSet).not.toHaveBeenCalled();
    sessionSet.mockRestore();
  });

  it("never console.logs the image (A5)", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    setCapturedImage("SECRET_IMAGE_BYTES");
    takeCapturedImage();
    expect(logSpy).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();
    logSpy.mockRestore();
    errSpy.mockRestore();
  });
});
