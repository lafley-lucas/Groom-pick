"""Engine integration tests using MockVisionLLMClient.

These cover the parsing edge cases called out in spec §2 step 2 — code fences,
leading text, malformed JSON, missing fields — without burning Anthropic tokens.
"""

import json

import pytest

from newlook_engine.engine import (
    ResponseParseError,
    SchemaValidationError,
    VisionCallError,
    analyze_selfie,
)
from newlook_engine.prompt_loader import RubricPrompt
from newlook_engine.vision_client import MockVisionLLMClient, VisionRequest


def _good_payload() -> dict:
    return {
        "is_face_visible": True,
        "lighting_note": "위쪽 조명 반사 있음",
        "partial_occlusion": "",
        "eyebrow": {"score": 64, "observations": "정돈 양호", "quest": "미간 잡털 정리"},
        "skin": {"score": 58, "observations": "Tzone 모공 약간", "quest": "BHA 토너"},
        "overall_note": "관리 중 단계",
    }


_FIXED_RUBRIC = RubricPrompt(version="test-v0", prompt="dummy prompt")


@pytest.mark.asyncio
async def test_happy_path_parses_clean_json():
    client = MockVisionLLMClient(json.dumps(_good_payload()))
    outcome = await analyze_selfie("Zm9v", "image/jpeg", client=client, rubric=_FIXED_RUBRIC)
    assert outcome.prompt_version == "test-v0"
    assert outcome.result.eyebrow.score == 64
    assert outcome.result.overall_score == 61


@pytest.mark.asyncio
async def test_strips_json_code_fence():
    body = "```json\n" + json.dumps(_good_payload()) + "\n```"
    client = MockVisionLLMClient(body)
    outcome = await analyze_selfie("Zm9v", "image/jpeg", client=client, rubric=_FIXED_RUBRIC)
    assert outcome.result.skin.score == 58


@pytest.mark.asyncio
async def test_strips_bare_code_fence():
    body = "```\n" + json.dumps(_good_payload()) + "\n```"
    client = MockVisionLLMClient(body)
    outcome = await analyze_selfie("Zm9v", "image/jpeg", client=client, rubric=_FIXED_RUBRIC)
    assert outcome.result.is_face_visible is True


@pytest.mark.asyncio
async def test_malformed_json_raises_parse_error():
    client = MockVisionLLMClient("not json at all")
    with pytest.raises(ResponseParseError) as exc:
        await analyze_selfie("Zm9v", "image/jpeg", client=client, rubric=_FIXED_RUBRIC)
    assert exc.value.raw_excerpt  # populated for debugging


@pytest.mark.asyncio
async def test_missing_required_field_raises_schema_error():
    payload = _good_payload()
    del payload["eyebrow"]
    client = MockVisionLLMClient(json.dumps(payload))
    with pytest.raises(SchemaValidationError):
        await analyze_selfie("Zm9v", "image/jpeg", client=client, rubric=_FIXED_RUBRIC)


@pytest.mark.asyncio
async def test_score_out_of_range_raises_schema_error():
    payload = _good_payload()
    payload["eyebrow"]["score"] = 150
    client = MockVisionLLMClient(json.dumps(payload))
    with pytest.raises(SchemaValidationError):
        await analyze_selfie("Zm9v", "image/jpeg", client=client, rubric=_FIXED_RUBRIC)


@pytest.mark.asyncio
async def test_vision_call_error_drops_image_from_exception():
    """Spec A5: an underlying error must not preserve image_b64 in the chain.

    We can't observe what doesn't get logged, but we can confirm that the
    raised VisionCallError carries no reference to the original request.
    """

    class BrokenClient:
        async def generate(self, request: VisionRequest):
            raise RuntimeError("network down")

    with pytest.raises(VisionCallError) as exc_info:
        await analyze_selfie("SECRET_BASE64", "image/jpeg", client=BrokenClient(), rubric=_FIXED_RUBRIC)
    # The wrapped exception message must not echo the base64 payload.
    assert "SECRET_BASE64" not in str(exc_info.value)
    cause = exc_info.value.__cause__
    assert cause is not None
    assert "SECRET_BASE64" not in str(cause)


@pytest.mark.asyncio
async def test_mock_client_receives_prompt():
    """Confirms RUBRIC_PROMPT_V2 actually flows through to the vision call."""
    client = MockVisionLLMClient(json.dumps(_good_payload()))
    await analyze_selfie("Zm9v", "image/png", client=client, rubric=_FIXED_RUBRIC)
    assert client.last_request is not None
    assert client.last_request.prompt == "dummy prompt"
    assert client.last_request.media_type == "image/png"
