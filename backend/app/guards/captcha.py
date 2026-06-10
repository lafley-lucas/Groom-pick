"""Captcha verification seam (B3).

Ships the NoOp verifier (dev default, always passes) and a REAL Cloudflare Turnstile
verifier (정식 오픈 봇 방어). Recaptcha remains a Protocol-conforming STUB. When a provider
is enabled, only build_captcha_verifier + that provider's body change.

A5: a failed verification carries the provider name + a static reason only — never the
image, never the token contents, never the secret.
"""

from __future__ import annotations

import logging
from typing import Callable, Optional, Protocol, runtime_checkable

logger = logging.getLogger("newlook_service.guards.captcha")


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
    """Cloudflare Turnstile (정식 오픈). Verifies the client token against siteverify.

    FAILS CLOSED: a missing secret (misconfig), a missing token, a siteverify "success:false",
    or a siteverify network error all raise CaptchaError -> 403. Fail-closed is the secure
    default — a Cloudflare outage blocks scans (which cost vision $) rather than letting bots
    through. `verify_fn` is injected only in tests; production uses the real httpx round-trip.
    A5: the secret/token are sent to Cloudflare only, never logged.
    """

    provider = "turnstile"
    SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

    def __init__(
        self, secret: str, verify_fn: Optional[Callable[[str, str], bool]] = None
    ) -> None:
        self._secret = secret or ""
        self._verify_fn = verify_fn or self._siteverify

    def verify(self, token: str | None) -> None:
        if not self._secret:  # provider=turnstile but no secret -> misconfig, fail closed
            raise CaptchaError(self.provider)
        if not token:  # no token from the client -> reject before any network round-trip
            raise CaptchaError(self.provider)
        try:
            ok = self._verify_fn(self._secret, token)
        except Exception as exc:  # noqa: BLE001 - any siteverify error -> fail closed
            logger.warning("turnstile siteverify error (fail-closed): %s", type(exc).__name__)
            raise CaptchaError(self.provider) from exc
        if not ok:
            raise CaptchaError(self.provider)

    def _siteverify(self, secret: str, token: str) -> bool:
        """Real Cloudflare round-trip. A5: posts secret+token to Cloudflare only; the
        response is a small JSON ({"success": bool, ...}) — no image, no PII."""
        import httpx

        resp = httpx.post(
            self.SITEVERIFY_URL,
            data={"secret": secret, "response": token},
            timeout=5.0,
        )
        resp.raise_for_status()
        return bool(resp.json().get("success"))


_PROVIDERS: dict[str, type] = {
    "noop": NoOpCaptchaVerifier,
    "recaptcha": RecaptchaVerifier,
}


def build_captcha_verifier(provider: str) -> CaptchaVerifier:
    """Resolve a verifier by config name (A4: provider is env-driven, not hardcoded).

    Turnstile is constructed with the backend secret from settings (read lazily so per-request
    env/cache changes are picked up); other providers are zero-arg.
    """
    if provider == "turnstile":
        from app.config import get_settings

        return TurnstileVerifier(secret=get_settings().turnstile_secret_key)
    try:
        return _PROVIDERS[provider]()
    except KeyError as exc:
        raise ValueError(f"unknown captcha_provider: {provider!r}") from exc
