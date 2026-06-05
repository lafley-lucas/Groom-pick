"""Live Gemini smoke test — proves the wiring works end-to-end.

Run: python scripts/smoke_gemini.py path/to/selfie.jpg
If no path is given, generates a synthetic 256x256 face-ish placeholder so the
pipeline can still be exercised (response will likely say is_face_visible=false,
which is itself a correct end-to-end result).

This script is intentionally NOT part of the pytest suite: it costs free-tier
quota on every run. Use sparingly.
"""

from __future__ import annotations

import asyncio
import base64
import io
import sys
from pathlib import Path

# Load .env if python-dotenv is around so the script feels like a real client.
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

from newlook_engine.engine import analyze_selfie  # noqa: E402
from newlook_engine.vision_client import GeminiVisionClient  # noqa: E402


def _make_placeholder_png() -> tuple[str, str]:
    """Tiny solid-color PNG. Gemini will correctly return is_face_visible=false."""
    raw = bytes.fromhex(
        "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4"
        "890000000d49444154789c63f8cfc0c0c0010000050001ff7e9eaa0000000049"
        "454e44ae426082"
    )
    return base64.b64encode(raw).decode(), "image/png"


def _load_image(path: Path) -> tuple[str, str]:
    suffix = path.suffix.lower()
    media = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
    if suffix not in media:
        raise SystemExit(f"unsupported image extension: {suffix}")
    return base64.b64encode(path.read_bytes()).decode(), media[suffix]


async def main() -> None:
    if len(sys.argv) > 1:
        img_b64, media_type = _load_image(Path(sys.argv[1]))
        print(f"using image: {sys.argv[1]} ({media_type})")
    else:
        img_b64, media_type = _make_placeholder_png()
        print("using synthetic placeholder PNG (expect is_face_visible=false)")

    client = GeminiVisionClient()
    outcome = await analyze_selfie(img_b64, media_type, client=client)

    print(f"\nmodel:           {outcome.model}")
    print(f"prompt_version:  {outcome.prompt_version}")
    print(f"is_face_visible: {outcome.result.is_face_visible}")
    if not outcome.result.is_face_visible:
        print("→ Gemini correctly declined an unsuitable image. Pipeline OK.")
        return
    print(f"overall_score:   {outcome.result.overall_score}")
    print(f"eyebrow.score:   {outcome.result.eyebrow.score}")
    print(f"eyebrow.obs:     {outcome.result.eyebrow.observations}")
    print(f"eyebrow.quest:   {outcome.result.eyebrow.quest}")
    print(f"skin.score:      {outcome.result.skin.score}")
    print(f"skin.obs:        {outcome.result.skin.observations}")
    print(f"skin.quest:      {outcome.result.skin.quest}")
    if outcome.result.lighting_note:
        print(f"lighting_note:   {outcome.result.lighting_note}")
    if outcome.result.partial_occlusion:
        print(f"occlusion:       {outcome.result.partial_occlusion}")
    if outcome.result.overall_note:
        print(f"overall_note:    {outcome.result.overall_note}")


if __name__ == "__main__":
    asyncio.run(main())
