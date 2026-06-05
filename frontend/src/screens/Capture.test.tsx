import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// --- mocks (no real network, no real camera, no real MediaPipe) ---
const postScanMock = vi.fn();
const navigateMock = vi.fn();

// classifyError mirrors the real api: an HttpError-shaped throw => "engine", else => "network".
// The real one is unit-tested separately (api.test.ts); here we just need a deterministic stub.
vi.mock("../api", () => ({
  postScan: (...args: unknown[]) => postScanMock(...args),
  classifyError: (e: unknown) =>
    e && typeof e === "object" && (e as { name?: string }).name === "HttpError"
      ? "engine"
      : "network",
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

// Liveness detector is stubbed: status/countFaces are reassigned per test to drive the 0/1/2
// branches without loading any WASM/model.
let detectorStatus: "idle" | "loading" | "ready" | "error" = "ready";
let countFacesImpl = vi.fn(() => 1);
vi.mock("../camera/useFaceLandmarker", () => ({
  useFaceLandmarker: () => ({
    status: detectorStatus,
    error: null,
    detect: () => null,
    countFaces: countFacesImpl,
  }),
}));

// The camera child is stubbed so the test drives capture WITHOUT getUserMedia. It exposes
// buttons that fire onCapture (with a stand-in base64) and onFallbackToFile.
vi.mock("./CameraCapture", () => ({
  default: ({
    onCapture,
    onFallbackToFile,
  }: {
    onCapture: (b: string, m: "image/jpeg") => void;
    onFallbackToFile: () => void;
  }) => (
    <div>
      <button onClick={() => onCapture("camera-base64-stub", "image/jpeg")}>do-capture</button>
      <button onClick={() => onFallbackToFile()}>do-fallback</button>
    </div>
  ),
}));

// The image guard is stubbed so we control ok/!ok without real decoding (jsdom can't decode).
let base64GuardResult: { ok: boolean; reason?: string; base64?: string; mediaType?: string } = {
  ok: true,
  base64: "guarded-camera-b64",
  mediaType: "image/jpeg",
};
vi.mock("../imageGuard", () => ({
  processSelfieFile: vi.fn(async () => ({ ok: true, base64: "guarded-file-b64", mediaType: "image/jpeg" })),
  processSelfieBase64: vi.fn(async () => base64GuardResult),
}));

import Capture from "./Capture";
import { copy } from "../copy";

function renderCapture() {
  return render(
    <MemoryRouter>
      <Capture />
    </MemoryRouter>,
  );
}

// F4: render Capture as if the intake path navigated here with an intakeId on router state.
function renderCaptureWithIntake(intakeId: string) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/capture", state: { intakeId } }]}>
      <Capture />
    </MemoryRouter>,
  );
}

// jsdom's <img> never fires load/error for a data URL, which would hang the liveness decode.
// Stub Image to resolve immediately so the liveness pre-check (countFaces) actually runs.
const OriginalImage = globalThis.Image;
class LoadingImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_v: string) {
    queueMicrotask(() => this.onload?.());
  }
}

beforeEach(() => {
  postScanMock.mockReset();
  postScanMock.mockResolvedValue({ branch: "S-First", scan_id: "s1" });
  navigateMock.mockReset();
  detectorStatus = "ready";
  countFacesImpl = vi.fn(() => 1);
  base64GuardResult = { ok: true, base64: "guarded-camera-b64", mediaType: "image/jpeg" };
  // @ts-expect-error test stub
  globalThis.Image = LoadingImage;
});

afterEach(() => {
  globalThis.Image = OriginalImage;
});

describe("Capture entry: camera (default) + album (secondary)", () => {
  it("shows both a camera and an album choice", () => {
    renderCapture();
    expect(screen.getByText(copy.captureChoice.cameraTitle)).toBeInTheDocument();
    expect(screen.getByText(copy.captureChoice.albumTitle)).toBeInTheDocument();
  });

  it("tapping the camera choice mounts the camera view", () => {
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    expect(screen.getByText("do-capture")).toBeInTheDocument();
  });

  it("a 1-face capture funnels through the SAME pipeline -> postScan -> /result", async () => {
    countFacesImpl = vi.fn(() => 1);
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    fireEvent.click(screen.getByText("do-capture"));
    await waitFor(() => expect(postScanMock).toHaveBeenCalledTimes(1));
    expect(postScanMock).toHaveBeenCalledWith(
      "guarded-camera-b64",
      "image/jpeg",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(navigateMock).toHaveBeenCalledWith("/result", expect.anything());
  });

  it("a 0-face capture is cut off BEFORE analysis with the retake liveness notice", async () => {
    countFacesImpl = vi.fn(() => 0);
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    fireEvent.click(screen.getByText("do-capture"));
    await waitFor(() => expect(screen.getByText(copy.liveness.noFace)).toBeInTheDocument());
    expect(postScanMock).not.toHaveBeenCalled();
  });

  it("a 2-face capture is cut off BEFORE analysis with the one-person liveness notice", async () => {
    countFacesImpl = vi.fn(() => 2);
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    fireEvent.click(screen.getByText("do-capture"));
    await waitFor(() => expect(screen.getByText(copy.liveness.multiFace)).toBeInTheDocument());
    expect(postScanMock).not.toHaveBeenCalled();
  });

  it("skips the client liveness check when the detector isn't ready (server is the real defense)", async () => {
    detectorStatus = "loading";
    const countFaces = vi.fn(() => 0); // would reject IF it ran
    countFacesImpl = countFaces;
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    fireEvent.click(screen.getByText("do-capture"));
    // detector not ready -> liveness skipped -> analysis proceeds despite the 0 it would return.
    await waitFor(() => expect(postScanMock).toHaveBeenCalledTimes(1));
    expect(countFaces).not.toHaveBeenCalled();
  });

  it("a guard rejection on the camera path surfaces a reason code, not the base64 (A5)", async () => {
    base64GuardResult = { ok: false, reason: "tooSmallOrBroken" };
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    fireEvent.click(screen.getByText("do-capture"));
    await waitFor(() =>
      expect(screen.getByText(copy.guardReject.tooSmallOrBroken)).toBeInTheDocument(),
    );
    expect(postScanMock).not.toHaveBeenCalled();
  });

  it("forwards the intakeId from router state to postScan on the CAMERA path (F4)", async () => {
    countFacesImpl = vi.fn(() => 1);
    renderCaptureWithIntake("intake-123");
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    fireEvent.click(screen.getByText("do-capture"));
    await waitFor(() => expect(postScanMock).toHaveBeenCalledTimes(1));
    expect(postScanMock).toHaveBeenCalledWith(
      "guarded-camera-b64",
      "image/jpeg",
      expect.objectContaining({ intakeId: "intake-123", signal: expect.any(AbortSignal) }),
    );
  });

  it("forwards the intakeId from router state to postScan on the ALBUM path (F4)", async () => {
    renderCaptureWithIntake("intake-456");
    // album path: file input change -> processSelfieFile -> analyze.
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "selfie.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(postScanMock).toHaveBeenCalledTimes(1));
    expect(postScanMock).toHaveBeenCalledWith(
      "guarded-file-b64",
      "image/jpeg",
      expect.objectContaining({ intakeId: "intake-456", signal: expect.any(AbortSignal) }),
    );
  });

  it("the selfie-only path (no router state) scans WITHOUT an intakeId (unchanged)", async () => {
    countFacesImpl = vi.fn(() => 1);
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    fireEvent.click(screen.getByText("do-capture"));
    await waitFor(() => expect(postScanMock).toHaveBeenCalledTimes(1));
    const opts = postScanMock.mock.calls[0][2] as Record<string, unknown>;
    expect(opts).not.toHaveProperty("intakeId");
  });

  it("the camera fallback returns to the choice view (album path), never a dead end", () => {
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    expect(screen.getByText("do-capture")).toBeInTheDocument();
    fireEvent.click(screen.getByText("do-fallback"));
    // back to the choice view
    expect(screen.getByText(copy.captureChoice.cameraTitle)).toBeInTheDocument();
  });
});

// --- F2 timeout + error routing (fake timers) -------------------------------
// These drive analyze()'s AbortController: 8s -> slow re-navigate, 20s -> abort -> timeout,
// plus the network/engine classification of a thrown postScan. The detector is forced "loading"
// so the liveness decode (which needs the async Image microtask) is skipped — keeps the timing
// deterministic under fake timers.
describe("Capture F2: timeout + error routing", () => {
  beforeEach(() => {
    detectorStatus = "loading"; // skip liveness so analyze() runs immediately
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  async function captureOnce() {
    renderCapture();
    fireEvent.click(screen.getByText(copy.captureChoice.cameraTitle));
    fireEvent.click(screen.getByText("do-capture"));
    // flush the synchronous part of analyze() (guard is a resolved promise).
    await vi.advanceTimersByTimeAsync(0);
  }

  it("navigates to /analyzing with slow=false first, then re-navigates slow=true at 8s", async () => {
    // postScan never resolves -> we can observe the 8s slow transition.
    postScanMock.mockReturnValue(new Promise(() => {}));
    await captureOnce();
    expect(navigateMock).toHaveBeenCalledWith("/analyzing", { state: { slow: false } });

    await vi.advanceTimersByTimeAsync(8000);
    expect(navigateMock).toHaveBeenCalledWith("/analyzing", {
      state: { slow: true },
      replace: true,
    });
  });

  it("aborts at 20s and routes to /scan-error with kind=timeout", async () => {
    // postScan rejects WHEN its signal aborts (mimics fetch's AbortError).
    postScanMock.mockImplementation(
      (_b: string, _m: string, opts: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          opts.signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    await captureOnce();
    await vi.advanceTimersByTimeAsync(20000);
    expect(navigateMock).toHaveBeenCalledWith("/scan-error", {
      state: { kind: "timeout" },
      replace: true,
    });
  });

  it("routes a fetch reject to /scan-error with kind=network", async () => {
    postScanMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await captureOnce();
    await vi.advanceTimersByTimeAsync(0);
    expect(navigateMock).toHaveBeenCalledWith("/scan-error", {
      state: { kind: "network" },
      replace: true,
    });
  });

  it("routes a non-2xx HttpError to /scan-error with kind=engine", async () => {
    const httpErr = Object.assign(new Error("request failed: /api/scan 502"), {
      name: "HttpError",
    });
    postScanMock.mockRejectedValue(httpErr);
    await captureOnce();
    await vi.advanceTimersByTimeAsync(0);
    expect(navigateMock).toHaveBeenCalledWith("/scan-error", {
      state: { kind: "engine" },
      replace: true,
    });
  });
});
