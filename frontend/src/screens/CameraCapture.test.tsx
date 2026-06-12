import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import CameraCapture from "./CameraCapture";
import { copy } from "../copy";

// CameraCapture is exercised with getUserMedia stubbed — NO real camera/stream/network. We
// assert: secure-context + permission failures fall back to file (never a dead end), a
// successful capture stops every track (#9 camera off) and hands base64 to onCapture (A5: the
// base64 is never logged).

const stopMock = vi.fn();
function fakeStream() {
  return { getTracks: () => [{ stop: stopMock }] } as unknown as MediaStream;
}

let getUserMediaMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  stopMock.mockReset();
  getUserMediaMock = vi.fn();
  // default: secure context with a working camera.
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "mediaDevices", {
    value: { getUserMedia: getUserMediaMock },
    configurable: true,
  });
  // jsdom's HTMLVideoElement.play is not implemented — stub it.
  window.HTMLMediaElement.prototype.play = vi.fn(async () => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CameraCapture (getUserMedia stubbed)", () => {
  it("falls back to the file path when the context is not secure (never a dead end)", async () => {
    Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
    const onError = vi.fn();
    const onFallback = vi.fn();
    render(<CameraCapture onCapture={vi.fn()} onError={onError} onFallbackToFile={onFallback} />);
    await waitFor(() => expect(onError).toHaveBeenCalledWith("insecure_context"));
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(getUserMediaMock).not.toHaveBeenCalled();
  });

  it("classifies a permission denial and falls back to file (A5: coarse kind only)", async () => {
    getUserMediaMock.mockRejectedValue(
      Object.assign(new Error("denied with secret detail"), { name: "NotAllowedError" }),
    );
    const onError = vi.fn();
    const onFallback = vi.fn();
    render(<CameraCapture onCapture={vi.fn()} onError={onError} onFallbackToFile={onFallback} />);
    await waitFor(() => expect(onError).toHaveBeenCalledWith("permission_denied"));
    expect(onFallback).toHaveBeenCalledTimes(1);
    // A5: the surfaced value is a coarse tag, not the raw error message.
    expect(onError).not.toHaveBeenCalledWith(expect.stringContaining("secret"));
  });

  it("renders an iOS-safe <video> (playsInline + muted) once a stream is acquired", async () => {
    getUserMediaMock.mockResolvedValue(fakeStream());
    const { container } = render(
      <CameraCapture onCapture={vi.fn()} onError={vi.fn()} onFallbackToFile={vi.fn()} />,
    );
    const video = container.querySelector("video") as HTMLVideoElement;
    expect(video).toBeTruthy();
    // playsInline + muted are REQUIRED for iOS in-app capture.
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.muted).toBe(true);
  });

  it("stops every track on capture (#9 camera off) and hands base64 to onCapture (A5)", async () => {
    getUserMediaMock.mockResolvedValue(fakeStream());
    const onCapture = vi.fn();
    render(<CameraCapture onCapture={onCapture} onError={vi.fn()} onFallbackToFile={vi.fn()} />);

    // wait until the shoot button is enabled (stream ready)
    const shootBtn = await screen.findByText(copy.camera.shoot);
    // give the video some intrinsic size so capture() doesn't bail out
    const video = document.querySelector("video") as HTMLVideoElement;
    Object.defineProperty(video, "videoWidth", { value: 1280, configurable: true });
    Object.defineProperty(video, "videoHeight", { value: 720, configurable: true });
    // jsdom canvas: toDataURL exists (returns a stub data URL) — stub to a known value.
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ drawImage: vi.fn() })) as never;
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => "data:image/jpeg;base64,ZmFrZQ==") as never;

    fireEvent.click(shootBtn);

    await waitFor(() => expect(onCapture).toHaveBeenCalledTimes(1));
    expect(onCapture).toHaveBeenCalledWith("ZmFrZQ==", "image/jpeg");
    // #9: the stream's track was stopped (camera LED off).
    expect(stopMock).toHaveBeenCalled();
  });

  it("falls back to file when getUserMedia hangs past the timeout (iOS in-app freeze guard)", async () => {
    vi.useFakeTimers();
    // getUserMedia가 영영 settle 하지 않는 hang 상황(= 신고된 '화면 멈춤').
    getUserMediaMock.mockReturnValue(new Promise(() => {}));
    const onError = vi.fn();
    const onFallback = vi.fn();
    render(<CameraCapture onCapture={vi.fn()} onError={onError} onFallbackToFile={onFallback} />);
    // 타임아웃 전에는 아직 폴백/에러가 없어야 한다(정상 권한 응답 시간 보호).
    await vi.advanceTimersByTimeAsync(9000);
    expect(onFallback).not.toHaveBeenCalled();
    // 타임아웃 경과 후 막다른 길 대신 파일 경로로 폴백.
    await vi.advanceTimersByTimeAsync(2000);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("stops the stream and falls back when the album button is tapped", async () => {
    getUserMediaMock.mockResolvedValue(fakeStream());
    const onFallback = vi.fn();
    render(<CameraCapture onCapture={vi.fn()} onError={vi.fn()} onFallbackToFile={onFallback} />);
    const albumBtn = await screen.findByText(copy.camera.toAlbum);
    fireEvent.click(albumBtn);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(stopMock).toHaveBeenCalled();
  });
});
