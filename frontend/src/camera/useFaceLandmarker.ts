// Shared client-side face detector — the single MediaPipe load that BOTH F1 (camera liveness:
// 0-face / 2+-face rejection) and F3 (region markers) use. Loaded lazily and exactly once.
//
// Absolute constraints:
//   #9  — all detection is client-side. Nothing here uploads, localStorage's, or IndexedDB's
//         the image or any landmark; coordinates never leave the function scope.
//   A5  — no image base64 / landmark coordinate is ever console.log'd or put in an error message;
//         on failure we surface only a coarse string ("load_failed" / "detect_failed").
//   #7  — the jsdelivr CDN below serves the MediaPipe WASM (a LIBRARY asset), not embedded
//         third-party CONTENT; the model itself is self-hosted at /models. (spec F3.2)

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  FaceLandmarker,
  NormalizedLandmark,
} from "@mediapipe/tasks-vision";

// LIBRARY asset (WASM runtime) — not content. Self-hosting the WASM is fine later; the model
// (.task) is already self-hosted to keep face data fully first-party (#9).
const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm";
const MODEL_PATH = "/models/face_landmarker.task";

// numFaces >= 2 so liveness can actually SEE a second person and reject it (F1). 1 face only
// would make a two-person photo look like one face.
const MAX_FACES = 2;

type DetectInput = HTMLImageElement | HTMLVideoElement;

export type FaceLandmarkerStatus = "idle" | "loading" | "ready" | "error";

export interface UseFaceLandmarker {
  status: FaceLandmarkerStatus;
  // coarse, image-free error tag (A5) — null until something fails.
  error: string | null;
  // Detect a single face's landmarks. Returns the normalized (0~1) point array, or null when
  // the detector isn't ready / no face is found. Throws nothing to the caller (A5-safe).
  detect: (img: DetectInput) => NormalizedLandmark[] | null;
  // Count detected faces (0 / 1 / 2+) for F1 liveness gating. Returns 0 when not ready.
  countFaces: (img: DetectInput) => number;
}

// Module-level singletons: the load is shared across every hook consumer (one WASM + model
// download for the whole app). The promise is awaited concurrently by simultaneous mounts.
let landmarkerSingleton: FaceLandmarker | null = null;
let loadPromise: Promise<FaceLandmarker> | null = null;

async function loadLandmarker(): Promise<FaceLandmarker> {
  if (landmarkerSingleton) {
    return landmarkerSingleton;
  }
  if (loadPromise) {
    return loadPromise;
  }
  // Dynamic import keeps the (large) MediaPipe bundle out of the initial app chunk — it only
  // downloads when a screen first needs face detection.
  loadPromise = (async () => {
    const { FilesetResolver, FaceLandmarker } = await import(
      "@mediapipe/tasks-vision"
    );
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
    const instance = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_PATH },
      runningMode: "IMAGE",
      numFaces: MAX_FACES,
    });
    landmarkerSingleton = instance;
    return instance;
  })();
  try {
    return await loadPromise;
  } catch (e) {
    // Reset so a later mount can retry; never surface the raw error (it could, in theory,
    // carry asset bytes) — only the coarse tag propagates.
    loadPromise = null;
    throw e;
  }
}

// 미리 로드(preload): 캡처 화면 진입 전(인테이크에서 '바로 사진 찍기' 누를 때)에 호출하면 무거운
// MediaPipe WASM+모델 다운로드가 미리 시작돼, 카메라 화면이 '시작 중'에서 머무는 체감 렉을 줄인다.
// 실패는 조용히 무시 — 캡처 화면의 hook이 다시 시도/에러 처리한다(A5: 원본 에러 미노출).
export function preloadFaceLandmarker(): void {
  void loadLandmarker().catch(() => {});
}

/**
 * React hook exposing the shared face detector. Triggers the one-time lazy load on mount and
 * reports loading/error state; detect/countFaces are no-ops (null/0) until status is "ready".
 */
export function useFaceLandmarker(): UseFaceLandmarker {
  const [status, setStatus] = useState<FaceLandmarkerStatus>(
    landmarkerSingleton ? "ready" : "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(landmarkerSingleton);

  useEffect(() => {
    if (landmarkerSingleton) {
      landmarkerRef.current = landmarkerSingleton;
      setStatus("ready");
      return;
    }
    let cancelled = false;
    setStatus("loading");
    loadLandmarker()
      .then((instance) => {
        if (cancelled) {
          return;
        }
        landmarkerRef.current = instance;
        setStatus("ready");
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        // A5: coarse tag only — no asset/error detail.
        setError("load_failed");
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
    // We intentionally never close() the shared singleton on unmount — it's reused app-wide.
  }, []);

  const detect = useCallback((img: DetectInput): NormalizedLandmark[] | null => {
    const lm = landmarkerRef.current;
    if (!lm) {
      return null;
    }
    try {
      const result = lm.detect(img);
      const first = result.faceLandmarks?.[0];
      return first && first.length > 0 ? first : null;
    } catch {
      // A5: swallow — never log the image/landmarks; the caller treats null as "no face".
      return null;
    }
  }, []);

  const countFaces = useCallback((img: DetectInput): number => {
    const lm = landmarkerRef.current;
    if (!lm) {
      return 0;
    }
    try {
      const result = lm.detect(img);
      return result.faceLandmarks?.length ?? 0;
    } catch {
      return 0;
    }
  }, []);

  return { status, error, detect, countFaces };
}
