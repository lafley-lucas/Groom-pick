import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

// MediaPipe is stubbed: NO real WASM/model/network load happens in this test. detectImpl is
// reassigned per test so we can simulate 0 / 1 / 2 faces and load failure deterministically.
let detectImpl: (img: unknown) => { faceLandmarks: { x: number; y: number }[][] };
let createImpl: () => Promise<unknown>;

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: {
    forVisionTasks: vi.fn(async () => ({})),
  },
  FaceLandmarker: {
    createFromOptions: vi.fn(() => createImpl()),
  },
}));

// Imported AFTER the mock is registered. Note: the hook keeps a module-level singleton, so each
// test resets vitest's module registry to get a fresh (unloaded) detector.
async function freshHook() {
  vi.resetModules();
  const mod = await import("./useFaceLandmarker");
  return mod.useFaceLandmarker;
}

function makeLandmarker() {
  return { detect: (img: unknown) => detectImpl(img), close: vi.fn() };
}

beforeEach(() => {
  detectImpl = () => ({ faceLandmarks: [] });
  createImpl = async () => makeLandmarker();
});

const fakeImg = {} as HTMLImageElement;

describe("useFaceLandmarker", () => {
  it("loads lazily and reaches ready", async () => {
    const useFaceLandmarker = await freshHook();
    const { result } = renderHook(() => useFaceLandmarker());
    expect(["idle", "loading"]).toContain(result.current.status);
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.error).toBeNull();
  });

  it("detect returns null when no face is found", async () => {
    detectImpl = () => ({ faceLandmarks: [] });
    const useFaceLandmarker = await freshHook();
    const { result } = renderHook(() => useFaceLandmarker());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.detect(fakeImg)).toBeNull();
  });

  it("detect returns the first face's landmark array when a face is present", async () => {
    const face = [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }];
    detectImpl = () => ({ faceLandmarks: [face] });
    const useFaceLandmarker = await freshHook();
    const { result } = renderHook(() => useFaceLandmarker());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.detect(fakeImg)).toEqual(face);
  });

  it("countFaces reports 2 for a two-person photo (F1 liveness rejection path)", async () => {
    detectImpl = () => ({ faceLandmarks: [[{ x: 0, y: 0 }], [{ x: 1, y: 1 }]] });
    const useFaceLandmarker = await freshHook();
    const { result } = renderHook(() => useFaceLandmarker());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.countFaces(fakeImg)).toBe(2);
  });

  it("countFaces reports 0 for an empty result (no liveness)", async () => {
    detectImpl = () => ({ faceLandmarks: [] });
    const useFaceLandmarker = await freshHook();
    const { result } = renderHook(() => useFaceLandmarker());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.countFaces(fakeImg)).toBe(0);
  });

  it("detect/countFaces are safe no-ops before ready (null / 0)", async () => {
    // never resolve the create() promise -> stays in loading
    createImpl = () => new Promise(() => {});
    const useFaceLandmarker = await freshHook();
    const { result } = renderHook(() => useFaceLandmarker());
    expect(result.current.detect(fakeImg)).toBeNull();
    expect(result.current.countFaces(fakeImg)).toBe(0);
  });

  it("surfaces a coarse error tag on load failure (A5: no detail)", async () => {
    createImpl = async () => {
      throw new Error("wasm boom with secret asset bytes");
    };
    const useFaceLandmarker = await freshHook();
    const { result } = renderHook(() => useFaceLandmarker());
    await waitFor(() => expect(result.current.status).toBe("error"));
    // A5: the surfaced error is the coarse tag, NOT the underlying message.
    expect(result.current.error).toBe("load_failed");
    expect(result.current.error).not.toMatch(/wasm boom|secret|asset bytes/);
  });
});
