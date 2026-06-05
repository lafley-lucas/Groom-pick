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
    build_default_client,
)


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
