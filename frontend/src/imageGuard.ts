// B4 — lightweight client-side input guard (NOT the primary defense).
//
// The real liveness / AI-face / two-person / statue checks are the engine's
// is_face_visible + the server. This module only does the cheap pre-checks the PRD
// (§10 step3) asks for client-side, so obviously-bad input never even reaches the engine:
//   1. an image exists
//   2. exactly one file
//   3. allowed media-type (jpeg/png/webp)
//   4. canvas downscale to <=1024px on the long edge, re-encode
//   5. minimum resolution floor (width AND height >= 256) after decode
//
// #9 / A5: the base64 / image bytes produced here NEVER get console.log'd, thrown in an
// error message, or sent anywhere except the scan endpoint. Intermediate canvas/data
// live in memory only.

export const ALLOWED_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedMediaType = (typeof ALLOWED_MEDIA_TYPES)[number];

export const MAX_LONG_EDGE = 1024; // downscale target ceiling
export const MIN_EDGE = 256; // resolution floor: BOTH width and height must be >= this

export type FileCheck =
  | { ok: true; mediaType: AllowedMediaType }
  | { ok: false; reason: "empty" | "multiple" | "badFormat" };

/** Pure pre-decode validation of the FileList from <input type="file">. */
export function checkFiles(files: FileList | File[] | null): FileCheck {
  const list = files ? Array.from(files) : [];
  if (list.length === 0) {
    return { ok: false, reason: "empty" };
  }
  if (list.length > 1) {
    return { ok: false, reason: "multiple" };
  }
  const type = list[0].type;
  if (!ALLOWED_MEDIA_TYPES.includes(type as AllowedMediaType)) {
    return { ok: false, reason: "badFormat" };
  }
  return { ok: true, mediaType: type as AllowedMediaType };
}

/**
 * Compute the downscaled (width, height) for a source image.
 *
 * Rule: if the long edge exceeds MAX_LONG_EDGE, scale the whole image down so the long
 * edge equals MAX_LONG_EDGE (preserving aspect ratio). Otherwise leave it untouched
 * (we never upscale — a small-but-valid image is sent as-is and judged by the floor).
 * Returned dimensions are rounded to whole pixels.
 */
export function computeDownscale(
  width: number,
  height: number,
  maxLongEdge: number = MAX_LONG_EDGE,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Resolution floor: reject decoded images whose width OR height is below MIN_EDGE.
 *
 * Checking both edges (not just width) stops a degenerate sliver — e.g. 300x20 — from
 * sneaking past as if it were a usable selfie.
 */
export function meetsResolutionFloor(
  width: number,
  height: number,
  minEdge: number = MIN_EDGE,
): boolean {
  return width >= minEdge && height >= minEdge;
}

export type ProcessResult =
  | { ok: true; base64: string; mediaType: AllowedMediaType }
  | {
      ok: false;
      reason: "empty" | "multiple" | "badFormat" | "tooSmallOrBroken";
    };

// A decoded source the shared guard can measure + draw, regardless of where it came from
// (a <input type=file> File, or a camera <canvas>/data-URL). Keeping both paths behind ONE
// guard means the file path and the camera path can never diverge in what they accept.
type DecodedImage = {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
};

/**
 * The single guard core BOTH entry points funnel through: floor -> downscale -> re-encode JPEG.
 *
 * Re-encodes to JPEG (canvas.toDataURL) regardless of input type, which also strips a
 * filter/processing layer's metadata. Returns base64 WITHOUT the data: prefix (the engine
 * contract wants raw base64). Any decode/canvas failure surfaces only "tooSmallOrBroken" —
 * no image detail is ever exposed (#9 / A5).
 */
function guardDecoded(bitmap: DecodedImage): ProcessResult {
  if (!meetsResolutionFloor(bitmap.width, bitmap.height)) {
    return { ok: false, reason: "tooSmallOrBroken" };
  }

  const { width, height } = computeDownscale(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { ok: false, reason: "tooSmallOrBroken" };
  }
  bitmap.draw(ctx, width, height);

  // Re-encode to JPEG. dataURL form: "data:image/jpeg;base64,XXXX" -> strip the prefix.
  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return { ok: true, base64, mediaType: "image/jpeg" };
}

/**
 * Full client-side guard for the FILE path: file checks -> decode -> shared core.
 */
export async function processSelfieFile(
  files: FileList | File[] | null,
): Promise<ProcessResult> {
  const check = checkFiles(files);
  if (!check.ok) {
    return { ok: false, reason: check.reason };
  }
  const file = (files ? Array.from(files) : [])[0];

  let bitmap: DecodedImage;
  try {
    bitmap = await decodeImage(file);
  } catch {
    // A5: swallow the underlying error; never log/expose the image or decode detail.
    return { ok: false, reason: "tooSmallOrBroken" };
  }

  return guardDecoded(bitmap);
}

/**
 * Full client-side guard for the CAMERA path: raw base64 -> decode -> shared core.
 *
 * The camera already center-crops + downscales to 1024 before handing us base64, but we still
 * run it through the SAME guard (media-type, resolution floor, re-encode) so the camera and
 * file paths converge on one acceptance contract — a tampered/odd camera frame can't bypass
 * the floor. mediaType is validated against the allow-list (the camera only ever emits jpeg).
 *
 * #9 / A5: the base64 here lives only in memory and is never logged/thrown; on any decode
 * failure we surface only the coarse "tooSmallOrBroken" reason.
 */
export async function processSelfieBase64(
  base64: string,
  mediaType: string,
): Promise<ProcessResult> {
  if (!ALLOWED_MEDIA_TYPES.includes(mediaType as AllowedMediaType)) {
    return { ok: false, reason: "badFormat" };
  }
  if (!base64) {
    return { ok: false, reason: "empty" };
  }

  let bitmap: DecodedImage;
  try {
    bitmap = await decodeBase64(base64, mediaType as AllowedMediaType);
  } catch {
    // A5: swallow the underlying error; never log/expose the base64 or decode detail.
    return { ok: false, reason: "tooSmallOrBroken" };
  }

  return guardDecoded(bitmap);
}

async function decodeImage(file: File): Promise<DecodedImage> {
  const url = URL.createObjectURL(file);
  try {
    return await decodeFromSrc(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeBase64(
  base64: string,
  mediaType: AllowedMediaType,
): Promise<DecodedImage> {
  // No object URL to revoke for a data: URL; the string is GC'd with the function scope.
  return decodeFromSrc(`data:${mediaType};base64,${base64}`);
}

async function decodeFromSrc(src: string): Promise<DecodedImage> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("decode_failed"));
    el.src = src;
  });
  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
  };
}
