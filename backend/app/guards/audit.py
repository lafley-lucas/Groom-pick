"""Guard-config audit (STAGE 2 step ②, redteam fail-closed harness).

Closes two "silent gaps" the redteam flagged: a public default IP salt (PIPA: stored IP
hashes would be reversible by brute-forcing the 32-bit IPv4 space) and a noop captcha
provider (bot defense gap) that was only warned about in a comment, never enforced.

The audit returns the names of violated settings. The lifespan in app.main decides what
to do with them: fail-closed (RuntimeError) in production, prominent WARNING in dev/test.

A5 / PIPA: violations carry only the SETTING NAME (e.g. "ratelimit_ip_salt"), never the
actual salt value, a captcha token, or any image bytes.
"""

from __future__ import annotations

from app.config import DEV_IP_SALT_DEFAULT, DEV_SHARE_SECRET_DEFAULT, Settings


def audit_guard_config(settings: Settings) -> list[str]:
    """Return the names of guard settings that are unsafe for a real (production) env.

    Empty list = safe. Audit is skipped entirely when guards are disabled (dev/CI opt-out
    via GUARDS_ENABLED=false): with guards off there is no enforcement to misconfigure.

    Checks (scope-limited — do NOT add trusted-proxy/forwarded-for here, out of scope):
      * ratelimit_ip_salt is the public dev default or blank -> hashes are reversible.
      * captcha_provider == "noop" -> no real bot defense.
      * share_signing_secret is the public dev default or blank -> share tokens (B5) are
        forgeable (anyone could mint a fabricated before/after card).
    """
    if not settings.guards_enabled:
        return []

    violations: list[str] = []

    salt = (settings.ratelimit_ip_salt or "").strip()
    if salt == "" or salt == DEV_IP_SALT_DEFAULT:
        violations.append("ratelimit_ip_salt")

    if settings.captcha_provider == "noop":
        violations.append("captcha_provider")
    elif settings.captcha_provider == "turnstile" and not (
        settings.turnstile_secret_key or ""
    ).strip():
        # provider is the real Turnstile but the backend secret is blank -> siteverify can't
        # run and the verifier would fail-closed on every scan. Block startup in prod.
        violations.append("turnstile_secret_key")

    share_secret = (settings.share_signing_secret or "").strip()
    if share_secret == "" or share_secret == DEV_SHARE_SECRET_DEFAULT:
        violations.append("share_signing_secret")

    return violations
