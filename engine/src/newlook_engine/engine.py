"""analyze_selfie() — the single entry point STAGE 2 callers depend on.

Pipeline: VisionLLMClient → text → strip code fences → JSON parse → schema validate.
Spec A5: image base64 must never leak into logs or error payloads.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass

from pydantic import ValidationError

from newlook_engine.prompt_loader import RubricPrompt, load_rubric
from newlook_engine.types import MediaType, ScanResult
from newlook_engine.vision_client import (
    VisionLLMClient,
    VisionRequest,
    build_default_client,
)

logger = logging.getLogger("newlook_engine")

_CODE_FENCE_RE = re.compile(r"^\s*```(?:json)?\s*|\s*```\s*$", re.IGNORECASE)
_MAX_ERROR_EXCERPT = 300


class EngineError(Exception):
    """Base class for engine failures. The .image_b64 is NEVER captured here (A5)."""


class VisionCallError(EngineError):
    """Underlying vision LLM raised. Cause is chained but image is dropped."""


class ResponseParseError(EngineError):
    def __init__(self, message: str, raw_excerpt: str) -> None:
        super().__init__(message)
        self.raw_excerpt = raw_excerpt


class SchemaValidationError(EngineError):
    def __init__(self, message: str, raw_excerpt: str) -> None:
        super().__init__(message)
        self.raw_excerpt = raw_excerpt


@dataclass(frozen=True)
class AnalyzeOutcome:
    result: ScanResult
    prompt_version: str
    model: str


def _strip_code_fences(text: str) -> str:
    """Some vision models wrap JSON in ```json ... ```. Spec §2 step 2."""
    cleaned = text.strip()
    cleaned = _CODE_FENCE_RE.sub("", cleaned)
    # Some models prepend a ``` without a language tag too — re-run once to be safe.
    cleaned = _CODE_FENCE_RE.sub("", cleaned).strip()
    return cleaned


def _excerpt(text: str) -> str:
    return text[:_MAX_ERROR_EXCERPT]


async def analyze_selfie(
    image_b64: str,
    media_type: MediaType,
    *,
    client: VisionLLMClient | None = None,
    rubric: RubricPrompt | None = None,
) -> AnalyzeOutcome:
    """Run the v2 rubric over a base64 selfie and return a validated ScanResult.

    Args:
        image_b64: Base64-encoded image bytes (no data: prefix).
        media_type: MIME type matching the bytes.
        client: Override for tests. Defaults to env-driven build_default_client().
        rubric: Override for tests. Defaults to config/rubric.yaml.

    Raises:
        VisionCallError: vision LLM failed; image bytes are dropped before logging.
        ResponseParseError: model returned non-JSON.
        SchemaValidationError: JSON didn't conform to ScanResult.
    """
    rubric = rubric or load_rubric()
    client = client or build_default_client()

    request = VisionRequest(image_b64=image_b64, media_type=media_type, prompt=rubric.prompt)
    try:
        response = await client.generate(request)
    except Exception as exc:  # noqa: BLE001 — we explicitly re-wrap to drop image
        # A5: do NOT log the request — it contains image_b64. Log only the cause type.
        logger.exception(
            "vision call failed",
            extra={"media_type": media_type, "prompt_version": rubric.version},
        )
        raise VisionCallError(f"vision call failed: {type(exc).__name__}") from exc

    cleaned = _strip_code_fences(response.text)

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        excerpt = _excerpt(cleaned)
        logger.warning(
            "JSON parse failed",
            extra={
                "prompt_version": rubric.version,
                "model": response.model,
                "raw_excerpt": excerpt,
            },
        )
        raise ResponseParseError(f"could not parse JSON: {exc.msg}", excerpt) from exc

    try:
        result = ScanResult.model_validate(parsed)
    except ValidationError as exc:
        excerpt = _excerpt(cleaned)
        logger.warning(
            "schema validation failed",
            extra={
                "prompt_version": rubric.version,
                "model": response.model,
                "raw_excerpt": excerpt,
            },
        )
        raise SchemaValidationError(str(exc), excerpt) from exc

    return AnalyzeOutcome(result=result, prompt_version=rubric.version, model=response.model)
