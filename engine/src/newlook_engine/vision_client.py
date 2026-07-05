"""VisionLLMClient abstraction (spec A4).

Hardcoding the model id in source is forbidden — model deprecations would force
code changes across the codebase. Instead the model is injected via env/config
and swapped per call.

MockVisionLLMClient lets CI run the full engine pipeline without an API key.
"""

from __future__ import annotations

import asyncio
import base64
import os
from dataclasses import dataclass
from typing import Protocol

from newlook_engine.types import MediaType


@dataclass(frozen=True)
class VisionRequest:
    image_b64: str
    media_type: MediaType
    prompt: str
    max_tokens: int = 1200


@dataclass(frozen=True)
class VisionResponse:
    text: str
    model: str


# Transient upstream failures worth retrying: request timeout, rate limit, and 5xx.
# google-genai raises google.genai.errors.{ServerError,ClientError}, both APIError
# subclasses carrying the HTTP status in `.code`. We never retry 4xx auth/validation.
_RETRYABLE_STATUS = frozenset({408, 429, 500, 502, 503, 504})


def _is_transient_vision_error(exc: BaseException) -> bool:
    """True if the vision call should be retried — a transient 5xx/429/timeout, not a
    permanent 4xx. Duck-typed (no google import): match on `.code`, with the SDK's
    ServerError class name as a defensive fallback when no usable code is present."""
    code = getattr(exc, "code", None)
    if isinstance(code, int) and code in _RETRYABLE_STATUS:
        return True
    return type(exc).__name__ in {"ServerError", "ServiceUnavailable"}


async def _generate_with_retry(call, *, attempts=3, base_delay=0.5, sleep=asyncio.sleep):
    """Run blocking `call` off the event loop, retrying transient failures with
    exponential backoff. Permanent errors (4xx) and the final attempt re-raise at once.

    `sleep` is injectable so tests don't actually wait. This is the seam that absorbs
    Gemini's occasional 5xx (Sentry "vision call failed: ServerError" @ /api/scan)
    instead of forcing the user to retake their selfie."""
    for attempt in range(attempts):
        try:
            return await asyncio.to_thread(call)
        except Exception as exc:  # noqa: BLE001 — re-raised below; image never logged here
            if attempt == attempts - 1 or not _is_transient_vision_error(exc):
                raise
            await sleep(base_delay * (2**attempt))


class VisionLLMClient(Protocol):
    async def generate(self, request: VisionRequest) -> VisionResponse:  # pragma: no cover - protocol
        ...


class AnthropicVisionClient:
    """Real client. API key only read on the server — never exposed to browser callers."""

    def __init__(self, model: str | None = None, api_key: str | None = None) -> None:
        resolved_model = model or os.environ.get("VISION_MODEL", "claude-sonnet-4-6")
        resolved_key = api_key or os.environ.get("ANTHROPIC_API_KEY")
        if not resolved_key:
            raise RuntimeError(
                "ANTHROPIC_API_KEY is not set. Either set it or use VISION_CLIENT=mock for local dev."
            )
        from anthropic import AsyncAnthropic

        self._model = resolved_model
        self._client = AsyncAnthropic(api_key=resolved_key)

    async def generate(self, request: VisionRequest) -> VisionResponse:
        message = await self._client.messages.create(
            model=self._model,
            max_tokens=request.max_tokens,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": request.media_type,
                                "data": request.image_b64,
                            },
                        },
                        {"type": "text", "text": request.prompt},
                    ],
                }
            ],
        )
        text = "".join(
            block.text for block in message.content if getattr(block, "type", None) == "text"
        )
        return VisionResponse(text=text, model=self._model)


class GeminiVisionClient:
    """Free-tier vision client backed by Google Gemini.

    Why Gemini for the default: free quota covers v0 validation (gemini-2.5-flash:
    10 RPM / 250 RPD; gemini-2.0-flash: 15 RPM / 1500 RPD) and the SDK exposes a
    real JSON output mode so we don't depend on the model voluntarily emitting
    valid JSON.

    Get a key at https://aistudio.google.com/apikey — no card needed.
    """

    def __init__(self, model: str | None = None, api_key: str | None = None) -> None:
        resolved_model = model or os.environ.get("VISION_MODEL", "gemini-2.5-flash-lite")
        resolved_key = (
            api_key
            or os.environ.get("GEMINI_API_KEY")
            or os.environ.get("GOOGLE_API_KEY")
        )
        if not resolved_key:
            raise RuntimeError(
                "GEMINI_API_KEY is not set. Issue one at https://aistudio.google.com/apikey"
                " or use VISION_CLIENT=mock for local dev."
            )
        from google import genai

        self._model = resolved_model
        self._client = genai.Client(api_key=resolved_key)

    async def generate(self, request: VisionRequest) -> VisionResponse:
        from google.genai import types as gtypes

        image_bytes = base64.b64decode(request.image_b64)
        contents = [
            gtypes.Part.from_bytes(data=image_bytes, mime_type=request.media_type),
            request.prompt,
        ]
        # thinking_budget=0 disables 2.5-flash's default chain-of-thought, which
        # otherwise eats max_output_tokens and truncates the JSON mid-string.
        # temperature=0 is the [P5] patch from spec §8 — A2 N=10 on a real photo
        # showed skin-axis spread of 13 (band-crossing) at default temperature.
        # Locking temperature collapses the model's ambiguity between two readings
        # into a stable mode. Both knobs are A4-safe (model id still env-driven).
        config = gtypes.GenerateContentConfig(
            max_output_tokens=request.max_tokens,
            response_mime_type="application/json",
            temperature=0.0,
            thinking_config=gtypes.ThinkingConfig(thinking_budget=0),
        )
        # google-genai's sync client is the documented surface; off-thread to keep
        # FastAPI's event loop unblocked. _generate_with_retry absorbs transient
        # 5xx/429 (Gemini blips) with backoff so one upstream hiccup doesn't bubble
        # up as a user-facing 502 forcing a selfie re-take.
        def _call():
            return self._client.models.generate_content(
                model=self._model,
                contents=contents,
                config=config,
            )

        response = await _generate_with_retry(_call)
        text = response.text or ""
        return VisionResponse(text=text, model=self._model)


class MockVisionLLMClient:
    """Deterministic stub for tests + local UI dev. Returns the supplied scripted reply.

    Use scripted_text to test parsing edge cases (code fences, multi-block, malformed JSON).
    """

    def __init__(self, scripted_text: str, model: str = "mock") -> None:
        self._scripted_text = scripted_text
        self._model = model
        self.last_request: VisionRequest | None = None

    async def generate(self, request: VisionRequest) -> VisionResponse:
        self.last_request = request
        return VisionResponse(text=self._scripted_text, model=self._model)


def build_default_client() -> VisionLLMClient:
    kind = os.environ.get("VISION_CLIENT", "gemini").lower()
    if kind == "mock":
        return MockVisionLLMClient(scripted_text=_DEFAULT_MOCK_REPLY)
    if kind == "gemini":
        return GeminiVisionClient()
    if kind == "anthropic":
        return AnthropicVisionClient()
    raise ValueError(
        f"Unknown VISION_CLIENT={kind!r}. Use 'gemini', 'anthropic', or 'mock'."
    )


_DEFAULT_MOCK_REPLY = (
    '{"is_face_visible": true, "lighting_note": "", "partial_occlusion": "",'
    ' "eyebrow": {"score": 68, "observations": "눈썹 라인이 깔끔하고 좌우 대칭이 양호합니다.",'
    ' "quest": "미간 가운데 잡털 1~2개만 정리하면 더 또렷해집니다."},'
    ' "skin":    {"score": 62, "observations": "전반적으로 톤이 균일하나 Tzone에 모공이 약간 보입니다.",'
    ' "quest": "주 3회 BHA 토너로 모공 관리부터 시작해 보세요."},'
    ' "overall_note": "현재 관리 중 단계입니다. 두 축 모두 가산형으로 충분히 끌어올릴 수 있어요."}'
)
