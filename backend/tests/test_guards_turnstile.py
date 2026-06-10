"""Cloudflare Turnstile captcha verifier tests (B3 / G3, 정식 오픈 봇 방어).

ZERO network: the siteverify call is injected (verify_fn) so no real Cloudflare endpoint is
ever touched. Asserts the verifier fails CLOSED — a missing token, a missing secret, a
siteverify "success: false", or a siteverify network error all raise CaptchaError (-> 403).

A5: a rejection carries only the provider name; never the token, the secret, or any image.
"""

from __future__ import annotations

import pytest

from app.config import Settings
from app.guards.audit import audit_guard_config
from app.guards.captcha import (
    CaptchaError,
    TurnstileVerifier,
    build_captcha_verifier,
)


def test_turnstile_passes_when_siteverify_succeeds():
    seen: dict = {}

    def _ok(secret: str, token: str) -> bool:
        seen["secret"], seen["token"] = secret, token
        return True

    TurnstileVerifier(secret="sk-real", verify_fn=_ok).verify("tok-123")

    # The real secret + the client token are what get sent to siteverify.
    assert seen == {"secret": "sk-real", "token": "tok-123"}


def test_turnstile_rejects_when_siteverify_fails():
    v = TurnstileVerifier(secret="sk-real", verify_fn=lambda s, t: False)
    with pytest.raises(CaptchaError):
        v.verify("tok-123")


def test_turnstile_rejects_missing_token_without_calling_network():
    called = False

    def _spy(secret: str, token: str) -> bool:  # pragma: no cover - must NOT run
        nonlocal called
        called = True
        return True

    v = TurnstileVerifier(secret="sk-real", verify_fn=_spy)
    with pytest.raises(CaptchaError):
        v.verify(None)
    with pytest.raises(CaptchaError):
        v.verify("")
    assert called is False  # no token -> reject before any siteverify round-trip


def test_turnstile_fails_closed_when_secret_missing():
    # A turnstile provider with no secret is a misconfiguration; fail closed (never pass).
    v = TurnstileVerifier(secret="", verify_fn=lambda s, t: True)
    with pytest.raises(CaptchaError):
        v.verify("tok-123")


def test_turnstile_fails_closed_on_siteverify_exception():
    def _boom(secret: str, token: str) -> bool:
        raise RuntimeError("cloudflare unreachable")

    v = TurnstileVerifier(secret="sk-real", verify_fn=_boom)
    with pytest.raises(CaptchaError):
        v.verify("tok-123")


def test_build_captcha_verifier_turnstile_reads_secret_from_settings(monkeypatch):
    from app.config import get_settings

    monkeypatch.setenv("CAPTCHA_PROVIDER", "turnstile")
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "sk-from-env")
    get_settings.cache_clear()
    try:
        v = build_captcha_verifier("turnstile")
        assert isinstance(v, TurnstileVerifier)
        assert v._secret == "sk-from-env"
    finally:
        get_settings.cache_clear()


def test_audit_flags_turnstile_without_secret():
    s = Settings(
        guards_enabled=True,
        captcha_provider="turnstile",
        turnstile_secret_key="",
        ratelimit_ip_salt="unique-prod-salt",
        share_signing_secret="unique-prod-share",
    )
    assert "turnstile_secret_key" in audit_guard_config(s)


def test_audit_passes_turnstile_with_secret():
    s = Settings(
        guards_enabled=True,
        captcha_provider="turnstile",
        turnstile_secret_key="sk-real",
        ratelimit_ip_salt="unique-prod-salt",
        share_signing_secret="unique-prod-share",
    )
    # A properly-configured turnstile provider is NOT a violation (no captcha/secret flag).
    violations = audit_guard_config(s)
    assert "captcha_provider" not in violations
    assert "turnstile_secret_key" not in violations
