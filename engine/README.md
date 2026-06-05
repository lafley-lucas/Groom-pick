# NewLook Engine (v2)

Vision-LLM-backed groomedness analysis engine. Input: a selfie. Output: a validated
`ScanResult` with eyebrow + skin scores, observations, and quests.

This repo is **STAGE 1 only** per `newlook_engine_v2_spec.md`. The service-level MVP
(STAGE 2) builds on top of `analyze_selfie()` and lives in a separate repo.

## Hard constraints (never violate)

See spec §1. Key points the engine must honor:

- No appearance/attractiveness scoring. Only groomedness (additive).
- No identification. No facial-embedding storage.
- No comment on innate bone structure (jawline, nose, eye size, etc.).
- No "medical diagnosis" framing.
- **No image bytes in error logs** (A5).
- Model name **not hardcoded** — read from env (A4).
- Prompt **not inlined** — read from `config/rubric.yaml` and tracked by `prompt_version` (A3).

## Quickstart

Default backend is **Google Gemini** (free tier, no card required).
Issue a key at https://aistudio.google.com/apikey.

```bash
python -m venv .venv
.venv\Scripts\activate         # Windows PowerShell
pip install -r requirements-dev.txt

# Run tests (uses MockVisionLLMClient — no API call)
pytest

# Run the validation UI
cp .env.example .env           # then fill in GEMINI_API_KEY
uvicorn newlook_engine.server:app --reload --port 8000
# open http://127.0.0.1:8000/
```

### Vision backends

| `VISION_CLIENT` | Key env var | Free tier | Default model |
|---|---|---|---|
| `gemini` (default) | `GEMINI_API_KEY` | ✅ 15 RPM / 1000 RPD on 2.5-flash-lite | `gemini-2.5-flash-lite` |
| `anthropic` | `ANTHROPIC_API_KEY` | ❌ paid | `claude-sonnet-4-6` |
| `mock` | none | ✅ no network | `mock` |

**Model notes:**
- `gemini-2.5-flash-lite` is the validated default: A2 N=10 same-photo variance
  collapsed to spread=0 / σ=0 after the [P5] patch (temperature=0, thinking off).
- `gemini-2.5-flash` has higher quality but new projects are capped at 20 RPD.
- `gemini-2.0-flash` often has `limit: 0` on new projects — avoid.

Switch via `.env`. Spec A4: model id is **never** hardcoded — always read from
`VISION_MODEL`. If you hit Gemini's free RPD limit, swap `VISION_MODEL=gemini-2.0-flash`
for a higher daily cap, or fall back to `mock` for UI iteration.

## Public API

```python
from newlook_engine import analyze_selfie

outcome = await analyze_selfie(image_b64, "image/jpeg")
outcome.result.overall_score   # int 0..100
outcome.result.eyebrow.score
outcome.result.skin.observations
outcome.prompt_version         # log this on every Scan row
```

## Project layout

```
config/rubric.yaml              # RUBRIC_PROMPT_V2 + prompt_version (A3)
src/newlook_engine/
  types.py                      # ScanResult / AxisResult (Pydantic)
  prompt_loader.py              # Loads + validates rubric YAML
  vision_client.py              # VisionLLMClient protocol + Anthropic + Mock (A4)
  engine.py                     # analyze_selfie() — single public entry point
  server.py                     # FastAPI app + /api/scan + /api/feedback
static/index.html               # Browser harness for validation rounds
tests/                          # pytest suite (mock-driven, no live API)
```

## Stage 1 exit gate

- [x] Schema-validated `ScanResult` round-trip
- [x] `analyze_selfie()` parses code-fenced + bare-JSON replies, drops images on error
- [x] `VisionLLMClient` abstraction with Mock for CI
- [x] Validation harness UI with `felt_score_ok` / `felt_obs_ok` split (C1)
- [x] A2 re-measurement: N=10 same-photo variance, live Gemini (`gemini-2.5-flash-lite`,
      `prompt_version=v2.2.0`). Both validation selfies returned spread=0 / σ=0 →
      **PASS** (spec §6 budget ≤4). Raw: `scan_outputs/a2_photo1_v220.csv`,
      `scan_outputs/a2_photo2_v220.csv`.

## Next (Stage 2)

Service-level repo wraps this engine — see `newlook_mvp_prd.md`.
