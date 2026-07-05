"""Smoke tests for the client selection + Gemini wiring.

We don't hit the live Gemini API here — that's covered by manual smoke runs.
This file ensures build_default_client() routes correctly and GeminiVisionClient
fails fast with a helpful message when the key is missing.
"""

import pytest

from newlook_engine.vision_client import (
    AnthropicVisionClient,
    GeminiVisionClient,
    MockVisionLLMClient,
    _generate_with_retry,
    _is_transient_vision_error,
    build_default_client,
)


async def _noop_sleep(_delay):
    """Inject in place of asyncio.sleep so retry tests don't actually wait."""
    return None


class _FakeApiError(Exception):
    """Mimics google.genai.errors.APIError: carries an HTTP `code` attribute."""

    def __init__(self, code, message="boom"):
        super().__init__(message)
        self.code = code


class ServerError(_FakeApiError):
    """Same class name google-genai uses for 5xx — exercises the name fallback too."""


def test_default_is_gemini_when_unset(monkeypatch):
    monkeypatch.delenv("VISION_CLIENT", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "fake-key-for-construction")
    client = build_default_client()
    assert isinstance(client, GeminiVisionClient)


def test_mock_selectable_via_env(monkeypatch):
    monkeypatch.setenv("VISION_CLIENT", "mock")
    client = build_default_client()
    assert isinstance(client, MockVisionLLMClient)


def test_anthropic_selectable_via_env(monkeypatch):
    monkeypatch.setenv("VISION_CLIENT", "anthropic")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "fake-key-for-construction")
    client = build_default_client()
    assert isinstance(client, AnthropicVisionClient)


def test_unknown_client_raises(monkeypatch):
    monkeypatch.setenv("VISION_CLIENT", "nopenope")
    with pytest.raises(ValueError, match="Unknown VISION_CLIENT"):
        build_default_client()


def test_gemini_missing_key_raises_helpful_error(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY"):
        GeminiVisionClient()


def test_gemini_accepts_google_api_key_alias(monkeypatch):
    """google-genai's docs use GOOGLE_API_KEY in places; we accept either."""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key-for-construction")
    client = GeminiVisionClient()
    assert isinstance(client, GeminiVisionClient)


# --- transient-error retry (Sentry: "vision call failed: ServerError" @ /api/scan) ---


@pytest.mark.parametrize("code", [408, 429, 500, 502, 503, 504])
def test_transient_status_codes_are_retryable(code):
    assert _is_transient_vision_error(_FakeApiError(code)) is True


@pytest.mark.parametrize("code", [400, 401, 403, 404, 422])
def test_client_error_status_codes_are_not_retryable(code):
    assert _is_transient_vision_error(_FakeApiError(code)) is False


def test_server_error_by_name_is_retryable_even_without_code():
    # Defensive: a ServerError with no usable code still counts as transient.
    assert _is_transient_vision_error(ServerError(code=None)) is True


@pytest.mark.asyncio
async def test_retries_transient_then_succeeds():
    calls = {"n": 0}

    def call():
        calls["n"] += 1
        if calls["n"] < 3:
            raise ServerError(503, "upstream blip")
        return "ok"

    result = await _generate_with_retry(call, attempts=3, base_delay=0, sleep=_noop_sleep)
    assert result == "ok"
    assert calls["n"] == 3


@pytest.mark.asyncio
async def test_non_transient_raises_immediately_without_retry():
    calls = {"n": 0}

    def call():
        calls["n"] += 1
        raise _FakeApiError(400, "bad request")

    with pytest.raises(_FakeApiError):
        await _generate_with_retry(call, attempts=3, base_delay=0, sleep=_noop_sleep)
    assert calls["n"] == 1  # not retried


@pytest.mark.asyncio
async def test_exhausts_retries_and_raises_last_transient():
    calls = {"n": 0}

    def call():
        calls["n"] += 1
        raise ServerError(503, "still down")

    with pytest.raises(ServerError):
        await _generate_with_retry(call, attempts=3, base_delay=0, sleep=_noop_sleep)
    assert calls["n"] == 3  # attempted exactly `attempts` times
