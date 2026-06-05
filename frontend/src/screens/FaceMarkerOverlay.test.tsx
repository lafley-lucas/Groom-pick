import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { AxisView, ScanResponse } from "../api";
import { copy } from "../copy";

// useFaceLandmarker + the in-memory holder are mocked so the test is deterministic and network-
// free (NO real MediaPipe WASM/model load). detectImpl is reassigned per test to simulate a
// successful detection, a no-face null, or a never-ready detector.
let detectImpl: () => { x: number; y: number }[] | null;
let statusImpl: "idle" | "loading" | "ready" | "error";

// IMPORTANT: the real useFaceLandmarker returns `detect` via useCallback([]) — a STABLE reference
// across renders. The overlay lists `detect` in its detection effect's deps, so the mock MUST
// preserve that stability. A fresh `() => detectImpl()` per render would change the dep every
// render → effect re-runs → setState → re-render → infinite loop that pegs and crashes the vitest
// worker ("Worker exited unexpectedly"). Hold one stable fn that reads the (reassignable) impl.
const stableDetect = () => detectImpl();
const stableCountFaces = () => 1;

vi.mock("../camera/useFaceLandmarker", () => ({
  useFaceLandmarker: () => ({
    status: statusImpl,
    error: null,
    detect: stableDetect,
    countFaces: stableCountFaces,
  }),
}));

let takeImpl: () => string | null;
const clearMock = vi.fn();
vi.mock("../scan/capturedImage", () => ({
  takeCapturedImage: () => takeImpl(),
  clearCapturedImage: () => clearMock(),
  setCapturedImage: vi.fn(),
}));

import FaceMarkerOverlay from "./FaceMarkerOverlay";

// 468 dense points so every EYEBROW_IDX / SKIN_TZONE_IDX index resolves.
function fakeLandmarks() {
  return Array.from({ length: 468 }, (_, i) => ({ x: (i % 100) / 100, y: (i % 50) / 50 }));
}

function axis(name: string, score: number): AxisView {
  return { axis: name, score, band_label_key: "ongoing", observations: "", quest: "" };
}

function scanWith(axes: AxisView[]): ScanResponse {
  return {
    branch: "S-First",
    suppress_score: false,
    prompt_version: "v2.2.0",
    model: "mock",
    is_face_visible: true,
    overall_score: 50,
    overall_band_label_key: "ongoing",
    overall_note: "",
    axes,
    scan_id: "s1",
  };
}

// Decode the overlay's <img>: jsdom won't fire load on its own, so we set naturalWidth and
// dispatch the load event manually to drive the detect effect.
function decodeImage() {
  const img = document.querySelector("img");
  if (!img) return;
  Object.defineProperty(img, "naturalWidth", { value: 512, configurable: true });
  fireEvent.load(img);
}

beforeEach(() => {
  detectImpl = () => fakeLandmarks();
  statusImpl = "ready";
  takeImpl = () => "BASE64BYTES";
  clearMock.mockReset();
});

describe("FaceMarkerOverlay (F3, opt-in detail)", () => {
  it("renders the captured photo from the in-memory holder", () => {
    render(<FaceMarkerOverlay scan={scanWith([axis("eyebrow", 40), axis("skin", 40)])} />);
    const img = document.querySelector("img");
    expect(img?.getAttribute("src")).toContain("BASE64BYTES");
  });

  it("shades both regions when both axes are below the band (score<55)", async () => {
    render(<FaceMarkerOverlay scan={scanWith([axis("eyebrow", 40), axis("skin", 50)])} />);
    decodeImage();
    // guidance-toned labels appear for the flagged axes.
    expect(await screen.findByText("눈썹 영역")).toBeTruthy();
    expect(screen.getByText("피부 관리 포인트")).toBeTruthy();
    // two accent-soft polygons, never red.
    await waitFor(() => expect(document.querySelectorAll("polygon").length).toBe(2));
    document.querySelectorAll("polygon").forEach((p) => {
      expect(p.getAttribute("fill")).toBe("var(--nl-accent-soft)");
      const stroke = p.getAttribute("fill")! + (p.getAttribute("stroke") ?? "");
      expect(stroke).not.toMatch(/red|#f00|#ff0000/i);
    });
  });

  it("shades only the one axis below threshold (a well-kept axis is never marked, #4)", async () => {
    render(<FaceMarkerOverlay scan={scanWith([axis("eyebrow", 40), axis("skin", 70)])} />);
    decodeImage();
    expect(await screen.findByText("눈썹 영역")).toBeTruthy();
    expect(screen.queryByText("피부 관리 포인트")).toBeNull();
    await waitFor(() => expect(document.querySelectorAll("polygon").length).toBe(1));
  });

  it("shows the positive 'well kept' note (no markers) when both axes are 55+", async () => {
    render(<FaceMarkerOverlay scan={scanWith([axis("eyebrow", 60), axis("skin", 80)])} />);
    decodeImage();
    expect(await screen.findByText(copy.faceMarker.allGood)).toBeTruthy();
    expect(document.querySelectorAll("polygon").length).toBe(0);
  });

  it("degrades gracefully (image only, no markers, no error) when detection finds no face", async () => {
    detectImpl = () => null; // no usable landmarks
    render(<FaceMarkerOverlay scan={scanWith([axis("eyebrow", 40), axis("skin", 40)])} />);
    decodeImage();
    // no polygons, no region labels — but the photo is still shown (graceful, not an error).
    await waitFor(() => expect(document.querySelector("img")).toBeTruthy());
    expect(document.querySelectorAll("polygon").length).toBe(0);
    expect(screen.queryByText("눈썹 영역")).toBeNull();
  });

  it("shows the graceful note (no marker section) when no photo was stashed (#9)", () => {
    takeImpl = () => null;
    render(<FaceMarkerOverlay scan={scanWith([axis("eyebrow", 40), axis("skin", 40)])} />);
    expect(screen.getByText(copy.faceMarker.noDetect)).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
  });

  it("clears the in-memory holder on unmount (#9 — bytes never linger)", () => {
    const { unmount } = render(
      <FaceMarkerOverlay scan={scanWith([axis("eyebrow", 40), axis("skin", 40)])} />,
    );
    unmount();
    expect(clearMock).toHaveBeenCalled();
  });
});
