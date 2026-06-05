"""A2 same-photo variance measurement — STAGE 1 exit gate.

Spec §6 (engine v2): the v2 patch passes the rubric round if max per-axis
variance across N runs of the SAME photo stays within ~4 points. The synthetic
in-spec measurement only used 3 sets — this script does the real STAGE-1-exit
re-measurement against the live free-tier Gemini API.

Run:
    python scripts/a2_variance.py path/to/selfie.jpg [--n 10] [--pace 7.0]

Why pacing: gemini-2.5-flash free tier is 10 RPM. 7-second pacing keeps us
under the limit even with retries. gemini-2.0-flash (15 RPM) can use --pace 4.

The script writes a CSV row per call so partial results survive a mid-run crash.
NO retries — A2 measures the model's intrinsic variance, not retry behavior.
Each ServerError counts as a failed sample (skipped, logged), not a re-attempt.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import csv
import statistics
import sys
import time
from datetime import datetime
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

# Windows consoles default to cp949/cp1252 and crash on the ✓/✗ status glyphs.
# Force UTF-8 so the per-call progress line prints on any platform.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from newlook_engine.engine import (  # noqa: E402
    EngineError,
    analyze_selfie,
)
from newlook_engine.vision_client import GeminiVisionClient  # noqa: E402

MEDIA_BY_EXT = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def _load_image(path: Path) -> tuple[str, str]:
    ext = path.suffix.lower()
    if ext not in MEDIA_BY_EXT:
        raise SystemExit(f"unsupported image extension: {ext}")
    return base64.b64encode(path.read_bytes()).decode(), MEDIA_BY_EXT[ext]


def _band(score: int) -> str:
    if score <= 54:
        return "start"
    if score <= 74:
        return "ongoing"
    return "well_groomed"


async def run(image_path: Path, n: int, pace: float, csv_path: Path) -> None:
    img_b64, media_type = _load_image(image_path)
    client = GeminiVisionClient()

    rows: list[dict] = []
    failures: list[str] = []

    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow([
            "call_idx",
            "ts",
            "model",
            "prompt_version",
            "is_face_visible",
            "eyebrow_score",
            "skin_score",
            "overall_score",
            "lighting_note",
            "partial_occlusion",
        ])

        for i in range(1, n + 1):
            t0 = time.monotonic()
            try:
                outcome = await analyze_selfie(img_b64, media_type, client=client)
            except EngineError as exc:
                failures.append(f"#{i}: {type(exc).__name__}: {exc}")
                print(f"[{i:>2}/{n}] FAIL {type(exc).__name__}")
            else:
                r = outcome.result
                ts = datetime.utcnow().isoformat(timespec="seconds")
                writer.writerow([
                    i, ts, outcome.model, outcome.prompt_version,
                    r.is_face_visible,
                    r.eyebrow.score, r.skin.score, r.overall_score,
                    r.lighting_note, r.partial_occlusion,
                ])
                fh.flush()
                rows.append({
                    "i": i,
                    "is_face_visible": r.is_face_visible,
                    "eyebrow": r.eyebrow.score,
                    "skin": r.skin.score,
                    "overall": r.overall_score,
                })
                vis = "✓" if r.is_face_visible else "✗"
                print(
                    f"[{i:>2}/{n}] {vis} eyebrow={r.eyebrow.score:>3} "
                    f"skin={r.skin.score:>3} overall={r.overall_score:>3}"
                )
            elapsed = time.monotonic() - t0
            if i < n:
                await asyncio.sleep(max(0.0, pace - elapsed))

    print("\n" + "=" * 60)
    print(f"A2 variance report  ·  image={image_path.name}  ·  N={n}")
    print("=" * 60)
    print(f"successful calls : {len(rows)}/{n}")
    if failures:
        print("failures:")
        for f in failures:
            print(f"  - {f}")

    if len(rows) < 2:
        print("\nnot enough successful samples to compute variance.")
        return

    visible_rows = [row for row in rows if row["is_face_visible"]]
    if len(visible_rows) < 2:
        print("\nmodel marked is_face_visible=false on most calls — pipeline OK but")
        print("variance not meaningful. Use a clearer selfie.")
        return

    def stats(key: str) -> tuple[int, int, int, float, float]:
        values = [row[key] for row in visible_rows]
        return (
            min(values), max(values), max(values) - min(values),
            statistics.fmean(values),
            statistics.pstdev(values) if len(values) > 1 else 0.0,
        )

    for axis in ("eyebrow", "skin", "overall"):
        lo, hi, spread, mean, stdev = stats(axis)
        bands = {_band(row[axis]) for row in visible_rows}
        band_note = f"band={next(iter(bands))}" if len(bands) == 1 else f"BANDS CROSSED: {sorted(bands)}"
        print(
            f"  {axis:<7} min={lo:>3} max={hi:>3} spread={spread:>3} "
            f"mean={mean:5.1f} σ={stdev:4.1f}  {band_note}"
        )

    # Spec §6 A2 verdict: max spread ≤ 4 → pass. ≤ 6 → marginal. > 6 → fail.
    max_spread = max(stats("eyebrow")[2], stats("skin")[2])
    print()
    if max_spread <= 4:
        verdict = "PASS — variance within spec §6 budget (≤4)."
    elif max_spread <= 6:
        verdict = "MARGINAL — spread 5–6, monitor before STAGE 2."
    else:
        verdict = "FAIL — spread >6, consider [P5] temperature fix / 2-step split."
    print(f"verdict: {verdict}")
    print(f"\nraw CSV: {csv_path}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("image", type=Path)
    parser.add_argument("--n", type=int, default=10, help="number of calls (default: 10)")
    parser.add_argument(
        "--pace",
        type=float,
        default=7.0,
        help="min seconds between calls (default 7.0 → safe under 10 RPM)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=ROOT / "scan_outputs" / "a2_variance.csv",
        help="CSV output path",
    )
    args = parser.parse_args()

    if not args.image.exists():
        raise SystemExit(f"image not found: {args.image}")

    asyncio.run(run(args.image, args.n, args.pace, args.out))


if __name__ == "__main__":
    main()
