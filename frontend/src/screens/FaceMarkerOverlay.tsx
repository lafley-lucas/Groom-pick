// F3 — opt-in face-region guide markers drawn ON the just-captured selfie.
//
// What this is (and ISN'T): the engine returns NO coordinates (spec §0). This component takes
// CLIENT-detected landmarks (the shared MediaPipe hook) and, for any axis the engine scored
// below the 관리-시작 band (score < 55), shades that axis's GENERAL face region as a gentle
// "이 영역을 함께 봐요" guide. It is NOT "AI가 정밀하게 짚은 위치" — the copy and the soft,
// diffuse shading are deliberately under-claimed (spec F3.1, #8).
//
// Absolute constraints:
//   #9  — the photo bytes come from the in-memory holder ONLY (no router state / storage). We
//         take() them once on mount (read-and-null) and clear() on unmount. Never logged (A5).
//   #4  — only score<55 axes get a region (buildRegions); a well-kept axis is never marked, and
//         the empty-region state reads positively ("잘 유지되고 있어요"), not as a blank failure.
//   #8/§2 — shading is accent-soft (terracotta), NEVER red / a traffic-light. Guidance-toned
//         labels come from faceRegions; no "진단/정확한 위치" wording anywhere.
//   M5  — this is mounted ONLY behind an opt-in toggle on the quest detail, never on S-First.
//   A5  — on a detection gap we render the photo (or a calm note), never an error or coordinates.

import { useEffect, useRef, useState } from "react";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { ScanResponse } from "../api";
import { buildRegions, type FaceRegion } from "../camera/faceRegions";
import { useFaceLandmarker } from "../camera/useFaceLandmarker";
import { takeCapturedImage, clearCapturedImage } from "../scan/capturedImage";
import { copy } from "../copy";
import { Notice } from "../ui";

// Detection outcome for THIS overlay: "pending" until the image decodes + the detector runs;
// "done" once we've decided (regions may be empty); "no_image" when nothing was stashed.
type DetectState = "pending" | "done" | "no_image";

export default function FaceMarkerOverlay({ scan }: { scan: ScanResponse }) {
  const { status: detectorStatus, detect } = useFaceLandmarker();
  // Take the captured bytes EXACTLY ONCE for this mount (read-and-null). Held in a ref so a
  // re-render can't re-take (the holder is already null after the first read). #9/A5.
  const imageRef = useRef<string | null | undefined>(undefined);
  if (imageRef.current === undefined) {
    imageRef.current = takeCapturedImage();
  }
  const imageBase64 = imageRef.current;

  const [regions, setRegions] = useState<FaceRegion[]>([]);
  const [state, setState] = useState<DetectState>(imageBase64 ? "pending" : "no_image");
  // flips to true once the <img> has decoded — a real effect dependency so detection runs only
  // after the bitmap is available (MediaPipe needs a decoded image).
  const [imgLoaded, setImgLoaded] = useState(false);
  const imgElRef = useRef<HTMLImageElement>(null);

  // #9: belt-and-suspenders — drop any holder reference on unmount (the take() above already
  // nulled the module holder; this guards against a fresh scan being stashed while we're mounted).
  useEffect(() => {
    return () => {
      clearCapturedImage();
    };
  }, []);

  // Run detection once the detector is ready AND the <img> has decoded. We don't await a CDN/
  // model load here beyond the shared hook; if it never becomes ready we just show the photo.
  useEffect(() => {
    if (!imageBase64) {
      return;
    }
    if (detectorStatus !== "ready") {
      // still loading (or failed) — leave state "pending"; the photo renders regardless. If the
      // detector errors, the hook surfaces status "error" and we fall through to a no-marker view.
      if (detectorStatus === "error") {
        setRegions([]);
        setState("done");
      }
      return;
    }
    const img = imgElRef.current;
    if (!imgLoaded || !img || img.naturalWidth === 0) {
      // <img> not decoded yet; the onLoad handler flips imgLoaded -> this effect re-runs.
      return;
    }
    // detect() is A5-safe: it returns null (never throws) on no-face / detector hiccup, and never
    // logs the image or the coordinates.
    const landmarks: NormalizedLandmark[] | null = detect(img);
    setRegions(buildRegions(landmarks, scan.axes));
    setState("done");
  }, [imageBase64, detectorStatus, imgLoaded, scan.axes, detect]);

  // No photo was stashed (e.g. user deep-linked the detail without a fresh capture) — graceful,
  // never an error. The quest itself continues unaffected.
  if (!imageBase64 || state === "no_image") {
    return <Notice>{copy.faceMarker.noDetect}</Notice>;
  }

  // Both axes well-kept (no region) AFTER a successful detect — positive state, not a blank.
  const bothWellKept = state === "done" && regions.length === 0;

  return (
    <section style={{ marginTop: 16 }}>
      <p style={{ fontSize: 13, color: "var(--nl-text-secondary)", marginBottom: 8 }}>
        {copy.faceMarker.intro}
      </p>
      <div style={{ position: "relative", width: "100%", borderRadius: "var(--nl-card-radius)", overflow: "hidden" }}>
        <img
          ref={imgElRef}
          src={`data:image/jpeg;base64,${imageBase64}`}
          alt=""
          style={{ display: "block", width: "100%", height: "auto" }}
          // flip imgLoaded once the photo decodes -> the detect effect re-runs against the bitmap.
          onLoad={() => setImgLoaded(true)}
        />
        {/* normalized 0~1 viewBox so polygon points map straight from landmark coords. The
            shading is accent-soft (#8/§2 — never red/traffic-light), translucent and diffuse so
            it reads as "함께 볼 영역", not a precise pin. */}
        {regions.length > 0 && (
          <svg
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
            aria-hidden
          >
            {regions.map((r) => (
              <polygon
                key={r.axis}
                points={r.points.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="var(--nl-accent-soft)"
                fillOpacity={0.5}
                stroke="var(--nl-accent)"
                strokeOpacity={0.4}
                strokeWidth={0.004}
              />
            ))}
          </svg>
        )}
      </div>

      {/* Guidance labels under the photo — guidance-toned (faceRegions builds "눈썹 영역" /
          "피부 관리 포인트"); never "문제/진단" (#4/#8). Only shown for flagged axes. */}
      {regions.length > 0 && (
        <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "flex", gap: 8, flexWrap: "wrap" }}>
          {regions.map((r) => (
            <li
              key={r.axis}
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: "var(--nl-accent)",
                background: "var(--nl-accent-soft)",
                borderRadius: 999,
                padding: "4px 10px",
              }}
            >
              {r.label}
            </li>
          ))}
        </ul>
      )}

      {bothWellKept && <Notice>{copy.faceMarker.allGood}</Notice>}
    </section>
  );
}
