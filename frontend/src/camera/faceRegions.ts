// F3 — face-region mapping (pure functions, no MediaPipe import so they stay trivially
// testable). The engine does NOT know WHERE on the face anything is (OUT of scope, spec §0);
// this module takes client-detected landmarks + the engine's per-axis SCORES and, only when an
// axis is in the "관리 시작" band (score < 55), maps that axis to its general face region as a
// gentle "이 영역을 함께 봐요" guide marker.
//
// Absolute constraints:
//   #4 / #8 — labels are guidance-toned ("눈썹 영역" / "피부 관리 포인트"), never "문제/진단/빨강".
//   #9 / A5 — landmarks stay client-side; nothing here logs or uploads coordinates.
//
// ⚠️ The score threshold is the *only* gate: an axis at/above 55 yields NO region (no marker on a
// well-kept axis — avoids a blaming tone). score is read from ScanResponse.axes (AxisView[]),
// NOT a (nonexistent) scan.eyebrow.score shape.

import type { AxisView } from "../api";

// Band gate (PRD §6.3 "관리 시작" band). An axis strictly below this gets a region marker.
export const REGION_SCORE_THRESHOLD = 55;

// MediaPipe Face Landmarker indices (spec F3.4). 468-point mesh, normalized 0~1 coords.
// eyebrow: both brow lines + glabella (미간). skin: T-zone (이마+코) + cheeks.
export const EYEBROW_IDX = [70, 63, 105, 66, 107, 9, 336, 296, 334, 293, 300, 168];
export const SKIN_TZONE_IDX = [10, 338, 297, 1, 2, 98, 327, 50, 280];

// A single guidance region: a label + the normalized polygon points to shade on the overlay.
export interface FaceRegion {
  // axis key the region belongs to (so callers can correlate with AxisView).
  axis: "eyebrow" | "skin";
  // guidance-toned label (#4/#8 — never a diagnosis/blame label).
  label: string;
  // normalized (0~1) polygon points; the renderer multiplies by the displayed width/height.
  points: { x: number; y: number }[];
}

// Minimal shape we need off a NormalizedLandmark — keeps this module independent of the
// MediaPipe types (and so unit-testable with plain objects).
export interface LandmarkPoint {
  x: number;
  y: number;
}

const AXIS_LABELS: Record<"eyebrow" | "skin", string> = {
  eyebrow: "눈썹 영역",
  skin: "피부 관리 포인트",
};

const AXIS_INDICES: Record<"eyebrow" | "skin", number[]> = {
  eyebrow: EYEBROW_IDX,
  skin: SKIN_TZONE_IDX,
};

/** Read one axis's score off the engine's AxisView[]; null when the axis isn't present. */
function scoreFor(axes: AxisView[], axis: string): number | null {
  return axes.find((a) => a.axis === axis)?.score ?? null;
}

/**
 * Map landmarks + axis scores to guidance regions.
 *
 * A region is emitted for an axis ONLY when (a) the axis exists in `axes`, (b) its score is
 * strictly below REGION_SCORE_THRESHOLD (관리 시작 band), and (c) every index it needs is
 * present in `landmarks`. An axis at/above the threshold, or with missing landmarks, yields no
 * region — so a well-kept axis is never marked (#4) and detection gaps degrade gracefully.
 *
 * Returns an empty array when nothing qualifies (both axes 55+, or no usable landmarks).
 */
export function buildRegions(
  landmarks: LandmarkPoint[] | null | undefined,
  axes: AxisView[],
): FaceRegion[] {
  if (!landmarks || landmarks.length === 0) {
    return [];
  }
  const regions: FaceRegion[] = [];
  for (const axis of ["eyebrow", "skin"] as const) {
    const score = scoreFor(axes, axis);
    if (score === null || score >= REGION_SCORE_THRESHOLD) {
      continue;
    }
    const idx = AXIS_INDICES[axis];
    const points = idx.map((i) => landmarks[i]);
    // Defensive: skip the region if any index is out of range (partial/degenerate mesh).
    if (points.some((p) => p === undefined)) {
      continue;
    }
    regions.push({
      axis,
      label: AXIS_LABELS[axis],
      points: points.map((p) => ({ x: p.x, y: p.y })),
    });
  }
  return regions;
}
