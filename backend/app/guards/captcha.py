"""Captcha verification seam (B3).

v0 ships ONLY the NoOp verifier (dev default, always passes). Real providers are
Protocol-conforming STUBS that raise NotImplementedError — they are intentionally NOT
wired to any network (B3: "no real captcha connection now; provider slot only"). When a
provider is enabled later, only build_captcha_verifier and the stub bodies change.

A5: a failed verification carries the provider name + a static reason only — never the
image, never the token contents.
"""

from __future__ import annotations

from typing import Protocol, runtime_checkable


class CaptchaError(Exception):
    """Raised when captcha verification fails. Maps to HTTP 403 captcha_failed."""

    def __init__(self, provider: str) -> None:
        super().__init__(f"captcha verification failed ({provider})")
        self.provider = provider


@runtime_checkable
class CaptchaVerifier(Protocol):
    def verify(self, token: str | None) -> None:
        """Raise CaptchaError if the token is missing/invalid; return on success."""
        ...


class NoOpCaptchaVerifier:
    """Dev/CI default: always passes, even with no token. (B3 captcha_provider='noop')."""

    provider = "noop"

    def verify(self, token: str | None) -> None:  # noqa: D102 - always passes
        return None


class RecaptchaVerifier:
    """STUB. Not wired (no network in v0). Enable + implement before real traffic."""

    provider = "recaptcha"

    def verify(self, token: str | None) -> None:
        raise NotImplementedError(
            "RecaptchaVerifier is a provider stub and is not wired in v0"
        )


class TurnstileVerifier:
    """STUB. Not wired (no network in v0). Enable + implement before real traffic."""

    provider = "turnstile"

    def verify(self, token: str | None) -> None:
        raise NotImplementedError(
            "TurnstileVerifier is a provider stub and is not wired in v0"
        )


_PROVIDERS: dict[str, type] = {
    "noop": NoOpCaptchaVerifier,
    "recaptcha": RecaptchaVerifier,
    "turnstile": TurnstileVerifier,
}


def build_captcha_verifier(provider: str) -> CaptchaVerifier:
    """Resolve a verifier by config name (A4: provider is env-driven, not hardcoded)."""
    try:
        return _PROVIDERS[provider]()
    except KeyError as exc:
        raise ValueError(f"unknown captcha_provider: {provider!r}") from exc
