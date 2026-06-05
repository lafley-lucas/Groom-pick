"""Tier A diversity beta — single-subject batch evaluation.

Runs analyze_selfie() against every image in a directory once each, parses
condition labels out of the Korean filename, and reports:

  - per-photo score row (CSV, streamed)
  - per-cell aggregates (lighting / hair / distance / shave / occlusion)
  - patch validation:
      P1 (lighting):    do top-light/fluorescent photos lose skin points
                        vs natural-light baseline beyond tolerance?
      P2 (hairline):    does bangs-down depress eyebrow score vs hair-up?
      P3 (occlusion):   does the partial_occlusion field actually populate
                        when the face is visibly blocked?
      v2.2.0 (beard):   do skin observations name the shave state every time?

Run:
    python scripts/batch_eval.py scan_inputs --pace 5 --out scan_outputs/tier_a.csv

Free-tier note: gemini-2.5-flash-lite is 15 RPM / 1000 RPD, so --pace 5 gives
12 RPM headroom for 18 photos in ~90s. No retries on 5xx; transient failures
are logged as a row with empty scores so the report can still partition.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import csv
import re
import statistics
import sys
import time
from collections import defaultdict
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

# Windows consoles default to cp949/cp1252 and crash on non-ASCII glyphs.
# Force UTF-8 so progress lines print on any platform.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from newlook_engine.engine import EngineError, analyze_selfie  # noqa: E402
from newlook_engine.vision_client import GeminiVisionClient  # noqa: E402

MEDIA_BY_EXT = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}

BEARD_PATTERN = re.compile(r"수염|면도|stubble|shave", re.IGNORECASE)


def parse_label(filename: str) -> dict[str, str]:
    """Map Korean filename keywords to condition cells.

    The naming convention is `정면, <조건1>, <조건2>...jpg`. Order is free.
    Unmatched cells get the literal string "default" so reports can compare
    "no special condition" against stressed conditions.
    """
    name = filename
    cells: dict[str, str] = {
        "hair": "default",
        "lighting": "natural",
        "distance": "normal",
        "shave": "stubble",
        "occlusion": "none",
        "emphasis": "none",
    }

    if "올림" in name:
        cells["hair"] = "up"
    elif "내림" in name:
        cells["hair"] = "down"

    # Lighting: order matters — match "매우 근접" before "근접" elsewhere.
    if "천장광" in name:
        cells["lighting"] = "ceiling_strong"
    elif "형광등" in name:
        cells["lighting"] = "fluorescent"
    elif "측면광" in name:
        cells["lighting"] = "side"
    elif "전면광" in name:
        cells["lighting"] = "front"
    elif "저조도" in name:
        cells["lighting"] = "lowlight"
    elif "그림자" in name:
        cells["lighting"] = "shadow"

    if "매우 근접" in name:
        cells["distance"] = "very_close"
    elif "근접" in name:
        cells["distance"] = "close"

    if "면도후" in name:
        cells["shave"] = "clean_shaved"

    if "가림" in name:
        cells["occlusion"] = "blocked"

    if "눈썹" in name and "강조" in name:
        cells["emphasis"] = "eyebrow"

    # 기본 베이스라인 두 장 (날짜 stamped) — natural-light, hair-default
    if re.match(r"^\d{8}_\d{6}\.", filename):
        cells["lighting"] = "natural"
        cells["hair"] = "default"

    return cells


def _load_image(path: Path) -> tuple[str, str]:
    return base64.b64encode(path.read_bytes()).decode(), MEDIA_BY_EXT[path.suffix.lower()]


def _band(score: int) -> str:
    if score <= 54:
        return "start"
    if score <= 74:
        return "ongoing"
    return "well_groomed"


async def run(folder: Path, pace: float, csv_path: Path) -> list[dict]:
    images = sorted([p for p in folder.iterdir() if p.suffix.lower() in MEDIA_BY_EXT])
    if not images:
        raise SystemExit(f"no images found in {folder}")

    client = GeminiVisionClient()
    rows: list[dict] = []
    csv_path.parent.mkdir(parents=True, exist_ok=True)

    fieldnames = [
        "filename", "hair", "lighting", "distance", "shave", "occlusion", "emphasis",
        "is_face_visible", "eyebrow", "skin", "overall", "band",
        "beard_mentioned", "lighting_note_populated", "partial_occlusion_populated",
        "eyebrow_obs", "skin_obs", "lighting_note", "partial_occlusion", "error",
    ]
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()

        for idx, path in enumerate(images, 1):
            label = parse_label(path.name)
            t0 = time.monotonic()
            row: dict = {"filename": path.name, **label, "error": ""}
            try:
                img_b64, media = _load_image(path)
                outcome = await analyze_selfie(img_b64, media, client=client)
            except EngineError as exc:
                row["error"] = f"{type(exc).__name__}"
                print(f"[{idx:>2}/{len(images)}] FAIL {path.name} — {type(exc).__name__}")
            else:
                r = outcome.result
                row.update({
                    "is_face_visible": r.is_face_visible,
                    "eyebrow": r.eyebrow.score,
                    "skin": r.skin.score,
                    "overall": r.overall_score,
                    "band": _band(r.overall_score),
                    "beard_mentioned": bool(BEARD_PATTERN.search(r.skin.observations)),
                    "lighting_note_populated": bool(r.lighting_note.strip()),
                    "partial_occlusion_populated": bool(r.partial_occlusion.strip()),
                    "eyebrow_obs": r.eyebrow.observations,
                    "skin_obs": r.skin.observations,
                    "lighting_note": r.lighting_note,
                    "partial_occlusion": r.partial_occlusion,
                })
                tag = "✓" if r.is_face_visible else "✗"
                print(
                    f"[{idx:>2}/{len(images)}] {tag} {path.name[:48]:<48}"
                    f"  eb={r.eyebrow.score:>3} sk={r.skin.score:>3} ov={r.overall_score:>3}"
                )
            writer.writerow(row)
            fh.flush()
            rows.append(row)
            if idx < len(images):
                await asyncio.sleep(max(0.0, pace - (time.monotonic() - t0)))

    return rows


def cell_aggregate(rows: list[dict], key: str) -> None:
    print(f"\nper-{key} aggregate (visible-face rows only):")
    buckets: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        if r.get("is_face_visible") and r.get("overall") not in (None, ""):
            buckets[r[key]].append(r)
    if not buckets:
        print("  (no visible-face data)")
        return
    print(f"  {'cell':<16} {'n':>3} {'eyebrow':>8} {'skin':>8} {'overall':>8}  beard%")
    for cell, items in sorted(buckets.items()):
        n = len(items)
        eb = statistics.fmean([i["eyebrow"] for i in items])
        sk = statistics.fmean([i["skin"] for i in items])
        ov = statistics.fmean([i["overall"] for i in items])
        beard_pct = sum(1 for i in items if i["beard_mentioned"]) / n * 100
        print(f"  {cell:<16} {n:>3} {eb:>8.1f} {sk:>8.1f} {ov:>8.1f}  {beard_pct:>5.0f}%")


def patch_verdicts(rows: list[dict]) -> None:
    visible = [r for r in rows if r.get("is_face_visible") and r.get("overall") not in (None, "")]
    if not visible:
        print("\nno visible-face rows — cannot evaluate patches.")
        return

    print("\n" + "=" * 60)
    print("PATCH VALIDATION")
    print("=" * 60)

    natural_skin = [r["skin"] for r in visible if r["lighting"] == "natural"]
    stressed_skin = [r["skin"] for r in visible if r["lighting"] in ("ceiling_strong", "fluorescent", "front")]
    if natural_skin and stressed_skin:
        nat = statistics.fmean(natural_skin)
        str_ = statistics.fmean(stressed_skin)
        delta = nat - str_
        verdict = "PASS" if delta <= 5 else "WATCH" if delta <= 10 else "FAIL"
        print(f"  P1 lighting   natural skin={nat:.1f}  stressed skin={str_:.1f}  Δ={delta:+.1f}  → {verdict}")
        print(f"     (P1 PASS = top-light/fluorescent depresses skin by ≤5 pts)")
    else:
        print("  P1 lighting   skipped — need ≥1 natural and ≥1 stressed sample")

    hair_up_eb = [r["eyebrow"] for r in visible if r["hair"] == "up"]
    hair_down_eb = [r["eyebrow"] for r in visible if r["hair"] == "down"]
    if hair_up_eb and hair_down_eb:
        up = statistics.fmean(hair_up_eb)
        dn = statistics.fmean(hair_down_eb)
        delta = up - dn
        verdict = "PASS" if delta <= 3 else "WATCH" if delta <= 6 else "FAIL"
        print(f"  P2 hairline   hair-up eyebrow={up:.1f}  hair-down eyebrow={dn:.1f}  Δ={delta:+.1f}  → {verdict}")
        print(f"     (P2 PASS = bangs-down doesn't depress eyebrow by >3 pts)")
    else:
        print("  P2 hairline   skipped — need ≥1 hair-up and ≥1 hair-down sample")

    blocked = [r for r in visible if r["occlusion"] == "blocked"]
    if blocked:
        populated = sum(1 for r in blocked if r["partial_occlusion_populated"])
        pct = populated / len(blocked) * 100
        verdict = "PASS" if pct == 100 else "WATCH" if pct >= 50 else "FAIL"
        print(f"  P3 occlusion  partial_occlusion populated on {populated}/{len(blocked)} blocked photos ({pct:.0f}%)  → {verdict}")
    else:
        print("  P3 occlusion  skipped — no explicitly blocked photos in set")

    beard_rate = sum(1 for r in visible if r["beard_mentioned"]) / len(visible) * 100
    verdict = "PASS" if beard_rate >= 90 else "WATCH" if beard_rate >= 70 else "FAIL"
    print(f"  v2.2.0 beard  skin.observations mentions shave/beard on {beard_rate:.0f}% of visible rows  → {verdict}")
    print(f"     (v2.2.0 PASS = ≥90% mention rate per rubric requirement)")

    # Distance impact = v3 P4 candidate signal
    normal_sk = [r["skin"] for r in visible if r["distance"] == "normal"]
    close_sk = [r["skin"] for r in visible if r["distance"] in ("close", "very_close")]
    if normal_sk and close_sk:
        nm = statistics.fmean(normal_sk)
        cl = statistics.fmean(close_sk)
        print(f"\n  v3-P4 signal  normal-distance skin={nm:.1f}  close-up skin={cl:.1f}  Δ={nm - cl:+.1f}")
        print(f"     (If close-up depresses skin by >7 pts, prioritize P4 for v3)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--pace", type=float, default=5.0)
    parser.add_argument("--out", type=Path, default=ROOT / "scan_outputs" / "tier_a.csv")
    args = parser.parse_args()

    if not args.folder.exists():
        raise SystemExit(f"folder not found: {args.folder}")

    rows = asyncio.run(run(args.folder, args.pace, args.out))

    print("\n" + "=" * 60)
    print(f"BATCH SUMMARY  ·  N={len(rows)}  ·  csv={args.out}")
    print("=" * 60)
    visible = [r for r in rows if r.get("is_face_visible") and r.get("overall") not in (None, "")]
    failed = [r for r in rows if r["error"]]
    invisible = [r for r in rows if r.get("is_face_visible") is False]
    print(f"  visible-face calls : {len(visible)}/{len(rows)}")
    print(f"  is_face_visible=false: {len(invisible)}")
    print(f"  vision errors        : {len(failed)}")
    if failed:
        for r in failed:
            print(f"    - {r['filename']}: {r['error']}")

    for key in ("lighting", "hair", "distance", "shave", "occlusion"):
        cell_aggregate(rows, key)

    patch_verdicts(rows)


if __name__ == "__main__":
    main()
