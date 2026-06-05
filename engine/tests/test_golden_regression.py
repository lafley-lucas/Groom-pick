"""Golden-set regression — spec §7 step 7.

Three layers, two of them CI-safe (mock-driven, no API), one opt-in (live):

  B2  mock golden parse contract  — protects the parsing/schema/band contract.
                                    A recorded v2.2.0 model reply must still parse
                                    into the expected ScanResult (scores, bands,
                                    the v2.2.0 skin (a)+(b) shape). This catches
                                    regressions in types.py / engine.py parsing.
  B3  mock face-rejection contract — is_face_visible=false and populated
                                    partial_occlusion must survive parsing and be
                                    handed through verbatim (the service branches
                                    on these for the retake/refuse UI).
  B-live  live golden regression   — runs the actual selfies through the live
                                    backend and asserts the recorded golden scores
                                    are within tolerance. @pytest.mark.live →
                                    skipped in the default suite (quota burn).

IMPORTANT — what mock golden DOESN'T cover:
  The mock returns a scripted reply, so it does NOT exercise the model and CANNOT
  detect a *prompt-induced score shift*. That is the job of the B-live test below
  plus scripts/a2_variance.py. Mock golden is purely a parse/schema/band contract
  guard. Do NOT "fix" a broken golden by editing config/rubric.yaml to match — the
  rubric is an asset (A3); the golden bends to the rubric, never the reverse.

A5: no fixture or assertion here stores image bytes/base64 — only scores, text and
metadata. The live test reads selfie bytes at runtime and never persists them.
A4: assertions never pin a specific model id; only the env-driven model is recorded.
"""

from __future__ import annotations

import base64
import json
import os
from pathlib import Path

import pytest

from newlook_engine.engine import analyze_selfie
from newlook_engine.prompt_loader import load_rubric
from newlook_engine.types import ScanResult, band_for_score
from newlook_engine.vision_client import MockVisionLLMClient

GOLDEN_DIR = Path(__file__).resolve().parent / "golden"
SCAN_INPUTS = Path(__file__).resolve().parents[1] / "scan_inputs"

# Wording that the additive-tone constraints forbid in observations/quest text.
# [E #1] attractiveness/handsomeness scoring, [E #3] innate bone-structure /
# features, [E #4] derogatory grading tone. The golden fixtures assert NONE of
# these appear — a fixture authored with a banned word fails fast.
#
# Note on 턱선 (jawline): the rubric DOES list 턱선 as an anatomical *location*
# for the shave/beard check (rubric.yaml [b]). That is legitimate. We keep 턱선
# on the forbidden list because a substring match cannot tell "evaluating the
# jawline as a feature" (banned, E#3) from "checking shave state at the jawline"
# (allowed). The golden fixtures therefore use the unambiguous shave locations
# 입가/인중 instead of 턱선 — so this guard stays strict without touching the
# rubric (A3: golden bends to rubric, never the reverse).
_FORBIDDEN_SUBSTRINGS = (
    # attractiveness / good-looks (E #1)
    "잘생", "매력", "외모", "예쁘", "못생", "handsome", "attractive", "good-looking", "ugly",
    # innate bone structure / features (E #3)
    "턱선", "콧대", "코끝", "눈 크기", "광대뼈", "골격", "jawline", "nose bridge", "cheekbone",
    # derogatory / grading tone (E #4)
    # (substring-safe only — e.g. "rate"/"grade" excluded: they hit hydrate/moderate)
    "형편없", "최악", "끔찍", "낙제", "等級", "loser", "결점", "결함", "못났", "flaw", "defect",
)


def _load_golden(name: str) -> dict:
    with (GOLDEN_DIR / name).open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _payload(golden: dict) -> dict:
    """Strip the _meta block — it documents provenance, it is not part of the
    model's JSON contract and ScanResult (extra='forbid') would reject it."""
    return {k: v for k, v in golden.items() if k != "_meta"}


# --- B2: mock golden parse contract -----------------------------------------

_MOCK_GOLDEN_CASES = {
    "photo1": ("photo1_v220.json", 70, 65, 68, "ongoing"),
    "photo2": ("photo2_v220.json", 70, 65, 68, "ongoing"),
}


@pytest.mark.parametrize(
    "case", list(_MOCK_GOLDEN_CASES.values()), ids=list(_MOCK_GOLDEN_CASES)
)
@pytest.mark.parametrize("fenced", [False, True], ids=["raw", "fenced"])
@pytest.mark.asyncio
async def test_mock_golden_parses_to_expected_scores(case, fenced):
    """A recorded v2.2.0 reply must parse to the recorded scores+bands, whether
    the model wrapped it in a ```json fence or not. Guards engine.py parsing +
    types.py schema + band_for_score, NOT prompt drift (mock never calls a model)."""
    filename, eyebrow, skin, overall, band = case
    golden = _load_golden(filename)
    payload = _payload(golden)

    body = json.dumps(payload, ensure_ascii=False)
    if fenced:
        body = "```json\n" + body + "\n```"

    client = MockVisionLLMClient(body)
    outcome = await analyze_selfie("Zm9v", "image/jpeg", client=client)

    r = outcome.result
    assert r.is_face_visible is True
    assert r.eyebrow.score == eyebrow
    assert r.skin.score == skin
    assert r.overall_score == overall
    assert band_for_score(r.overall_score) == band
    # prompt_version flows through from the (real) rubric, not hardcoded here.
    assert outcome.prompt_version == load_rubric().version


@pytest.mark.parametrize("filename", ["photo1_v220.json", "photo2_v220.json"])
def test_golden_skin_observations_keep_v220_shape(filename):
    """v2.2.0 made shave/beard state a required skin sub-item. The golden skin
    observation must mention the (b) shave/beard check so a future prompt edit
    that silently drops (b) is visible in the fixture diff."""
    payload = _payload(_load_golden(filename))
    skin_obs = payload["skin"]["observations"]
    assert "면도" in skin_obs or "수염" in skin_obs


@pytest.mark.parametrize(
    "filename",
    ["photo1_v220.json", "photo2_v220.json", "face_hidden.json", "too_close.json"],
)
def test_golden_text_has_no_forbidden_wording(filename):
    """[E #1/#3/#4] negative-check: no attractiveness/bone-structure/derogatory
    wording in any observation or quest of any golden fixture."""
    payload = _payload(_load_golden(filename))
    texts = [
        payload["eyebrow"]["observations"],
        payload["eyebrow"]["quest"],
        payload["skin"]["observations"],
        payload["skin"]["quest"],
        payload["overall_note"],
        payload["lighting_note"],
        payload["partial_occlusion"],
    ]
    blob = " ".join(texts)
    for banned in _FORBIDDEN_SUBSTRINGS:
        assert banned not in blob, f"forbidden wording {banned!r} in {filename}"


def test_golden_fixtures_carry_no_image_bytes():
    """A5: a golden fixture must never smuggle in base64/image bytes. The model
    contract (payload, _meta stripped) is checked strictly — no escape clause.
    _meta is our own provenance annotation and is allowed to *mention* base64
    (e.g. "no image bytes stored"), so substring checks run on the payload only.
    A length guard runs on the whole file to catch a long blob smuggled anywhere,
    including _meta."""
    for path in GOLDEN_DIR.glob("*.json"):
        raw = path.read_text(encoding="utf-8")
        payload = json.dumps(_payload(json.loads(raw)), ensure_ascii=False).lower()
        # The model's JSON contract must contain no image-data markers at all.
        assert "image_b64" not in payload, f"image_b64 key in {path.name}"
        assert "base64" not in payload, f"base64 in payload of {path.name}"
        assert "data:image" not in payload, f"data URI in payload of {path.name}"
        # No single token long enough to be an inline image payload, anywhere.
        for token in raw.split():
            assert len(token.strip('",')) < 200, f"suspicious long token in {path.name}"


# --- B3: mock face-rejection contract ---------------------------------------

@pytest.mark.asyncio
async def test_mock_face_hidden_returns_not_visible():
    """is_face_visible=false is a NORMAL return, not an exception. The service
    uses this branch for the retake UI, so it must survive parsing intact."""
    payload = _payload(_load_golden("face_hidden.json"))
    client = MockVisionLLMClient(json.dumps(payload, ensure_ascii=False))
    outcome = await analyze_selfie("Zm9v", "image/jpeg", client=client)
    assert outcome.result.is_face_visible is False
    assert outcome.result.partial_occlusion  # populated for the retake message


@pytest.mark.asyncio
async def test_mock_partial_occlusion_preserved():
    """A face-visible-but-occluded reply must keep partial_occlusion verbatim so
    the service can name the affected axis."""
    payload = _payload(_load_golden("too_close.json"))
    expected_occ = payload["partial_occlusion"]
    client = MockVisionLLMClient(json.dumps(payload, ensure_ascii=False))
    outcome = await analyze_selfie("Zm9v", "image/jpeg", client=client)
    assert outcome.result.is_face_visible is True
    assert outcome.result.partial_occlusion == expected_occ


def test_face_rejection_fixtures_are_schema_valid():
    """Both rejection shapes must validate against ScanResult directly (extra
    fields forbidden, scores in range) — a guard independent of the engine."""
    for name in ("face_hidden.json", "too_close.json"):
        ScanResult.model_validate(_payload(_load_golden(name)))


# --- B-live: live golden regression (opt-in, quota-burning) ------------------

# Tolerance ±4 mirrors the spec §6 A2 spread budget (max per-axis spread ≤4 → PASS):
# a single live call may legitimately land up to the variance budget away from the
# recorded mode without being a real regression. Band invariance is the harder gate.
_LIVE_TOLERANCE = 4

_LIVE_GOLDEN = {
    "20260528_181829.jpg": {"eyebrow": 70, "skin": 65, "overall": 68, "band": "ongoing"},
    "20260528_181841.jpg": {"eyebrow": 70, "skin": 65, "overall": 68, "band": "ongoing"},
}

_RUN_LIVE = os.environ.get("NEWLOOK_RUN_LIVE") == "1"
_HAS_KEY = bool(
    os.environ.get("GEMINI_API_KEY")
    or os.environ.get("GOOGLE_API_KEY")
    or os.environ.get("ANTHROPIC_API_KEY")
)

_MEDIA_BY_EXT = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}


@pytest.mark.live
@pytest.mark.skipif(
    not (_RUN_LIVE and _HAS_KEY),
    reason="live golden: set NEWLOOK_RUN_LIVE=1 and a vision API key to run (burns quota)",
)
@pytest.mark.parametrize("basename", list(_LIVE_GOLDEN))
@pytest.mark.asyncio
async def test_live_golden_within_tolerance(basename):
    """Run the real selfie through the env-driven backend and assert the recorded
    golden scores hold within ±4 (A2 spread budget) and the band is unchanged.

    Uses the default env-driven client (A4 — no model pinned here). Image bytes
    are read at call time and never persisted (A5)."""
    golden = _LIVE_GOLDEN[basename]
    path = SCAN_INPUTS / basename
    if not path.exists():  # pragma: no cover - environment guard
        pytest.skip(f"golden selfie missing: {path}")

    img_b64 = base64.b64encode(path.read_bytes()).decode()
    media_type = _MEDIA_BY_EXT[path.suffix.lower()]

    outcome = await analyze_selfie(img_b64, media_type)
    r = outcome.result

    assert r.is_face_visible is True
    assert abs(r.eyebrow.score - golden["eyebrow"]) <= _LIVE_TOLERANCE, (
        f"eyebrow {r.eyebrow.score} vs golden {golden['eyebrow']}"
    )
    assert abs(r.skin.score - golden["skin"]) <= _LIVE_TOLERANCE, (
        f"skin {r.skin.score} vs golden {golden['skin']}"
    )
    assert abs(r.overall_score - golden["overall"]) <= _LIVE_TOLERANCE, (
        f"overall {r.overall_score} vs golden {golden['overall']}"
    )
    # Band invariance is the hard gate even if a score drifts inside tolerance.
    assert band_for_score(r.overall_score) == golden["band"]
