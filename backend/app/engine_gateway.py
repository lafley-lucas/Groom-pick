"""The ONLY module that imports the vision engine.

Keeping every engine import behind this one seam means:
  * the rest of the service depends on a small, stable surface;
  * if the engine later re-exports its error types from its top-level package,
    only this file changes.

Public engine contract (verified against newlook-engine main):
  * `analyze_selfie(image_b64, media_type, *, client=None, rubric=None)` is an
    async coroutine returning `AnalyzeOutcome(.result, .prompt_version, .model)`.
  * "face not visible" is a NORMAL return (`outcome.result.is_face_visible == False`),
    NOT an exception.
  * Hard failures raise `EngineError` subclasses: VisionCallError /
    ResponseParseError / SchemaValidationError.

Caveat: the engine's top-level `__init__` currently exports only `analyze_selfie`,
`ScanResult`, `AxisResult`. The documented error contract + `AnalyzeOutcome` live in
`newlook_engine.engine`. We import them from there because that IS the public error
contract (the engine's own FastAPI harness imports the same names the same way).
We do NOT touch internal helpers (vision_client internals, prompt_loader, etc.).
"""

from __future__ import annotations

from newlook_engine import ScanResult, analyze_selfie
from newlook_engine.engine import (
    AnalyzeOutcome,
    EngineError,
    ResponseParseError,
    SchemaValidationError,
    VisionCallError,
)

__all__ = [
    "analyze_selfie",
    "ScanResult",
    "AnalyzeOutcome",
    "EngineError",
    "VisionCallError",
    "ResponseParseError",
    "SchemaValidationError",
]
