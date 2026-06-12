// F1.3 — in-app camera: getUserMedia stream -> frame capture -> center-cropped 1024 JPEG
// -> base64 -> onCapture(base64, 'image/jpeg'). No upload button: capture flows straight into
// the same analysis pipeline as the file path.
//
// Absolute constraints:
//   #9  — the captured frame lives in memory ONLY. No localStorage/IndexedDB/disk write. The
//         stream is stopped (getTracks().stop()) the instant we capture or unmount, so the
//         camera LED goes off; the base64 is handed to the caller and not retained here.
//   #10 — the overlay copy guides a FACE selfie only; full-body / below-the-neck is never asked.
//   A5  — the base64 is never console.log'd or put in a thrown/error message. Camera failures
//         surface only a coarse `CameraErrorKind` tag (no image, no raw error detail).
//   iOS — <video playsInline muted> is required or iOS forces fullscreen and breaks in-app shoot.
//         getUserMedia needs a secure context (HTTPS/localhost) -> otherwise auto file fallback.

import { useCallback, useEffect, useRef, useState } from "react";
import { copy } from "../copy";

export type CameraErrorKind =
  | "permission_denied"
  | "no_device"
  | "insecure_context"
  | "unknown";

type Props = {
  onCapture: (base64: string, mediaType: "image/jpeg") => void;
  onError: (kind: CameraErrorKind) => void;
  // Any camera failure (no permission/device/secure-context) must fall to the file path —
  // a camera error is never a dead end (§9-A 막다른 길 ❌).
  onFallbackToFile: () => void;
};

const CAPTURE_SIDE = 1024; // square output edge (matches the file guard's downscale ceiling)
// iOS 인앱 webview(카톡 등)에선 getUserMedia가 권한 프롬프트 없이 영영 pending 하는 사례가 있어
// 셔터가 "켜는 중"에 영구히 멈춘다(= 신고된 '화면 멈춤'). 일정 시간 내 스트림이 안 오면 막다른 길
// 대신 파일 경로로 폴백한다(§9-A). 정상 권한 프롬프트 응답 시간은 충분히 포함하도록 넉넉히 잡는다.
const GET_USER_MEDIA_TIMEOUT_MS = 10000;

export default function CameraCapture({ onCapture, onError, onFallbackToFile }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);

  // Stop every track and drop the stream — turns the camera (LED) off immediately. Called on
  // capture, on the album fallback, and on unmount; safe to call more than once.
  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      // iOS getUserMedia requires a secure context; otherwise fall straight to the file path.
      if (!window.isSecureContext) {
        onError("insecure_context");
        onFallbackToFile();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        onError("no_device");
        onFallbackToFile();
        return;
      }
      try {
        // 타임아웃과 race: getUserMedia가 hang 해도 일정 시간 뒤 'timeout'으로 reject 시켜 파일 폴백.
        // 늦게 도착한 스트림이 카메라(LED)를 켠 채 새지 않도록, 타임아웃 후 도착분은 즉시 정리한다.
        let timedOut = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const gum = navigator.mediaDevices
          .getUserMedia({
            video: {
              facingMode: "user",
              width: { ideal: CAPTURE_SIDE },
              height: { ideal: CAPTURE_SIDE },
            },
            audio: false,
          })
          .then((s) => {
            if (timedOut || cancelled) {
              s.getTracks().forEach((t) => t.stop()); // 늦게 온 스트림 — 폐기.
              throw new Error("timeout");
            }
            return s;
          });
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new Error("timeout"));
          }, GET_USER_MEDIA_TIMEOUT_MS);
        });
        const stream = await Promise.race([gum, timeout]);
        clearTimeout(timer);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
          setReady(true);
        }
      } catch (e: unknown) {
        // A5: classify only by the DOMException name — never surface the raw error.
        const name = (e as { name?: string } | null)?.name;
        const kind: CameraErrorKind =
          name === "NotAllowedError"
            ? "permission_denied"
            : name === "NotFoundError"
              ? "no_device"
              : "unknown";
        onError(kind);
        onFallbackToFile(); // any camera error -> album path, never a dead end.
      }
    }
    void start();
    return () => {
      cancelled = true;
      stopStream();
    };
    // onCapture/onError/onFallbackToFile are stable from the parent; we start the stream once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const capture = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      return;
    }
    // center-crop the largest square, then draw it into a CAPTURE_SIDE canvas.
    const side = Math.min(video.videoWidth, video.videoHeight);
    const sx = (video.videoWidth - side) / 2;
    const sy = (video.videoHeight - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = CAPTURE_SIDE;
    canvas.height = CAPTURE_SIDE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.drawImage(video, sx, sy, side, side, 0, 0, CAPTURE_SIDE, CAPTURE_SIDE);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1); // strip the data: prefix
    stopStream(); // #9: kill the stream the instant we have the frame.
    // canvas/dataUrl are function-scoped -> GC'd. The base64 is the caller's to discard after analysis.
    onCapture(base64, "image/jpeg");
  }, [onCapture, stopStream]);

  return (
    <div>
      <div style={{ position: "relative", borderRadius: 16, overflow: "hidden", background: "var(--nl-surface)" }}>
        {/* playsInline + muted are REQUIRED for iOS in-app capture. */}
        {/* 미리보기만 거울반전(scaleX(-1)) — 일반 셀카처럼 자연스럽게 보이게. 캡처(canvas)는 반전 안 함:
            저장/분석 이미지는 실제 좌우를 유지(엔진 좌우 관찰 + 비포/애프터 일관성). 네이티브 카메라 동작과 동일. */}
        <video
          ref={videoRef}
          playsInline
          muted
          style={{
            width: "100%",
            display: "block",
            aspectRatio: "1 / 1",
            objectFit: "cover",
            transform: "scaleX(-1)",
          }}
        />
        {/* #10: face-only guidance overlay — never full-body framing. */}
        <p
          style={{
            position: "absolute",
            left: 12,
            right: 12,
            bottom: 12,
            margin: 0,
            padding: "10px 12px",
            borderRadius: 12,
            background: "rgba(0,0,0,0.55)",
            color: "#fff",
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          {copy.camera.guide}
        </p>
      </div>

      {/* 촬영 버튼을 프리뷰 '바로 아래'에 둔다 — 안내문구가 사이에 끼어 버튼을 화면 밖으로 밀어내지
          않게(스크롤 없이 한 화면에 촬영하기까지 들어오도록). 안내(#10·미저장)는 버튼 아래로 내린다. */}
      <button
        type="button"
        onClick={capture}
        disabled={!ready}
        style={{
          width: "100%",
          marginTop: 12,
          padding: "16px",
          borderRadius: "var(--nl-card-radius)",
          border: "none",
          background: ready ? "var(--nl-accent)" : "var(--nl-border-strong)",
          color: ready ? "var(--nl-accent-ink)" : "var(--nl-text-muted)",
          fontSize: 16,
          fontWeight: 600,
          cursor: ready ? "pointer" : "default",
          font: "inherit",
        }}
      >
        {ready ? copy.camera.shoot : copy.camera.starting}
      </button>

      {/* #10 face-only + 사진 미저장 안내(#9/A5) — 버튼 아래에 둬도 같은 화면에서 보인다. */}
      <p style={{ marginTop: 10, fontSize: 12, color: "var(--nl-text-muted)" }}>{copy.camera.faceOnly}</p>
      <p style={{ marginTop: 6, fontSize: 12, color: "var(--nl-text-muted)" }}>🔒 {copy.privacy.noStore}</p>

      <button
        type="button"
        onClick={() => {
          stopStream();
          onFallbackToFile();
        }}
        style={{
          width: "100%",
          marginTop: 12,
          padding: 8,
          border: "none",
          background: "transparent",
          color: "var(--nl-text-muted)",
          fontSize: 14,
          cursor: "pointer",
          font: "inherit",
        }}
      >
        {copy.camera.toAlbum}
      </button>
    </div>
  );
}
