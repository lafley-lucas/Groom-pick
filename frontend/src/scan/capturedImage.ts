// F3.4 — the (very short-lived) in-memory holder for the just-captured selfie base64, used by
// the opt-in FaceMarkerOverlay to draw region markers ON the photo. It exists ONLY because the
// markers need the same pixels the engine analyzed; the engine returns no coordinates (spec §0).
//
// ⚠️ Absolute constraint #9 (the single most important rule here):
//   - The base64 is "display-once". It lives in a MODULE-LEVEL variable — pure RAM. It is NEVER
//     written to router state (history.state — browsers serialize it, some back it with
//     sessionStorage), sessionStorage, localStorage, IndexedDB, or any persistence. grep the
//     repo: no image string ever reaches those sinks.
//   - takeCapturedImage() is one-shot: it reads AND nulls in the same call, so a single mount
//     consumes it and a stale reference can't linger.
//   - The overlay also clears() on unmount, and a fresh scan overwrites the previous value.
//
// A5: nothing here is ever console.log'd; the value is opaque image bytes.
//
// This is a pure side-effect on the analysis pipeline: Capture sets it just before postScan, and
// if the set is skipped/failed the scan is completely unaffected — markers simply don't render.

let _b64: string | null = null;

/** Stash the just-captured base64 (Capture calls this immediately before postScan). Overwrites
 *  any previous value so a new scan never shows the old photo. */
export function setCapturedImage(b64: string): void {
  _b64 = b64;
}

/** Read-and-clear: returns the stashed base64 once, then immediately nulls it so it can't be
 *  read twice or linger in memory. Returns null when nothing is stashed (overlay degrades to a
 *  marker-free state — never an error). */
export function takeCapturedImage(): string | null {
  const v = _b64;
  _b64 = null;
  return v;
}

/** Explicit clear (the overlay calls this on unmount as a belt-and-suspenders #9 guard). */
export function clearCapturedImage(): void {
  _b64 = null;
}
