"""Guard-config audit tests (redteam fail-closed harness). ZERO network: VISION_CLIENT=mock.

Covers the two silent gaps the redteam flagged — public IP salt + noop captcha — at two
levels:
  * audit_guard_config(settings) returns the right violation NAMES.
  * the startup lifespan fails closed (RuntimeError) in production and only warns in dev.

A5/PIPA negative-check: no message ever contains the actual salt value.
"""

from __future__ import annotations

import logging

import pytest
from fastapi.testclient import TestClient

from app.config import (
    DEV_IP_SALT_DEFAULT,
    DEV_SHARE_SECRET_DEFAULT,
    Settings,
    get_settings,
)
from app.guards.audit import audit_guard_config
from app.main import create_app


def _settings(**overrides) -> Settings:
    """Build a Settings ignoring ambient env so the audit is tested in isolation.

    _env_file=None stops pydantic-settings from reading a developer's local .env, and we
    pass every guard field explicitly.
    """
    base = dict(
        guards_enabled=True,
        environment="production",
        ratelimit_ip_salt=DEV_IP_SALT_DEFAULT,
        captcha_provider="noop",
        # A real share secret by default so the share-card audit (step ⑧) doesn't add noise to
        # the salt/captcha-focused checks; tests that exercise it set it explicitly.
        share_signing_secret="a-unique-prod-share-secret",
        # A real turnstile secret by default so a test that uses captcha_provider="turnstile" as
        # its "real provider" baseline isn't flagged for a blank secret (same noise-reduction
        # pattern as the share secret above). Tests for the missing-secret case set it explicitly.
        turnstile_secret_key="a-unique-prod-turnstile-secret",
    )
    base.update(overrides)
    return Settings(_env_file=None, **base)


# --- audit_guard_config unit checks -------------------------------------------------


def test_default_salt_is_a_violation():
    v = audit_guard_config(_settings())
    assert "ratelimit_ip_salt" in v


def test_blank_salt_is_a_violation():
    v = audit_guard_config(_settings(ratelimit_ip_salt="   "))
    assert "ratelimit_ip_salt" in v


def test_noop_captcha_is_a_violation():
    v = audit_guard_config(_settings(captcha_provider="noop"))
    assert "captcha_provider" in v


def test_real_salt_and_provider_no_violations():
    v = audit_guard_config(
        _settings(ratelimit_ip_salt="a-unique-prod-secret", captcha_provider="turnstile")
    )
    assert v == []


def test_guards_disabled_skips_audit():
    # Even with the worst config, guards_enabled=False means nothing to enforce.
    v = audit_guard_config(
        _settings(guards_enabled=False, ratelimit_ip_salt=DEV_IP_SALT_DEFAULT)
    )
    assert v == []


# --- share-card signing secret (step ⑧, B5) ---------------------------------------


def test_default_share_secret_is_a_violation():
    v = audit_guard_config(_settings(share_signing_secret=DEV_SHARE_SECRET_DEFAULT))
    assert "share_signing_secret" in v


def test_blank_share_secret_is_a_violation():
    v = audit_guard_config(_settings(share_signing_secret="   "))
    assert "share_signing_secret" in v


def test_real_share_secret_no_violation():
    v = audit_guard_config(_settings(share_signing_secret="a-unique-prod-share-secret"))
    assert "share_signing_secret" not in v


def test_share_secret_value_never_leaks_in_violation():
    """A5: the audit lists the field NAME, never the secret value."""
    # Isolate the share-secret check by pairing the dev secret with a real salt + captcha.
    v = audit_guard_config(
        _settings(
            ratelimit_ip_salt="a-unique-prod-secret",
            captcha_provider="turnstile",
            share_signing_secret=DEV_SHARE_SECRET_DEFAULT,
        )
    )
    assert v == ["share_signing_secret"]
    assert DEV_SHARE_SECRET_DEFAULT not in "".join(v)


def test_violation_names_never_leak_salt_value():
    """A5/PIPA negative-check: the audit output carries the SETTING NAME, never the salt."""
    secret_looking_salt = "super-secret-salt-value-DO-NOT-LEAK"
    # Isolate the salt check by pairing the unique salt with a real captcha provider.
    v = audit_guard_config(
        _settings(ratelimit_ip_salt=secret_looking_salt, captcha_provider="turnstile")
    )
    # A non-default salt is not a violation, so it must not appear at all.
    assert v == []
    # And the default-salt path emits only the field name, never the value.
    v2 = audit_guard_config(
        _settings(ratelimit_ip_salt=DEV_IP_SALT_DEFAULT, captcha_provider="turnstile")
    )
    assert v2 == ["ratelimit_ip_salt"]
    assert DEV_IP_SALT_DEFAULT not in "".join(v2)


# --- startup lifespan behavior ------------------------------------------------------


def _boot(monkeypatch, **env) -> None:
    """Enter the app lifespan (runs the startup audit) with the given env, then exit.

    TestClient as a context manager is what actually fires Starlette lifespan; plain
    TestClient(app) does not — which is why the existing suites are unaffected.

    A real SHARE_SIGNING_SECRET is supplied by default so the salt/captcha-focused boot tests
    aren't tripped by the step-⑧ share-card audit; callers can override it explicitly.
    """
    env.setdefault("SHARE_SIGNING_SECRET", "a-unique-prod-share-secret")
    # Same default as SHARE_SIGNING_SECRET: a real turnstile secret so the salt/captcha-focused
    # boot tests aren't tripped when they use CAPTCHA_PROVIDER=turnstile as the real-provider baseline.
    env.setdefault("TURNSTILE_SECRET_KEY", "a-unique-prod-turnstile-secret")
    for k, val in env.items():
        monkeypatch.setenv(k, val)
    get_settings.cache_clear()
    try:
        with TestClient(create_app()):
            pass
    finally:
        get_settings.cache_clear()


def test_production_default_salt_blocks_startup(monkeypatch):
    with pytest.raises(RuntimeError) as ei:
        _boot(
            monkeypatch,
            ENVIRONMENT="production",
            GUARDS_ENABLED="true",
            RATELIMIT_IP_SALT=DEV_IP_SALT_DEFAULT,
            CAPTCHA_PROVIDER="turnstile",
        )
    msg = str(ei.value)
    assert "ratelimit_ip_salt" in msg
    assert DEV_IP_SALT_DEFAULT not in msg  # A5: name only, never the value


def test_production_noop_captcha_blocks_startup(monkeypatch):
    with pytest.raises(RuntimeError) as ei:
        _boot(
            monkeypatch,
            ENVIRONMENT="production",
            GUARDS_ENABLED="true",
            RATELIMIT_IP_SALT="a-unique-prod-secret",
            CAPTCHA_PROVIDER="noop",
        )
    assert "captcha_provider" in str(ei.value)


def test_production_with_real_config_boots(monkeypatch):
    # No violations -> lifespan completes, no RuntimeError.
    _boot(
        monkeypatch,
        ENVIRONMENT="production",
        GUARDS_ENABLED="true",
        RATELIMIT_IP_SALT="a-unique-prod-secret",
        CAPTCHA_PROVIDER="turnstile",
    )


def test_dev_default_config_warns_but_boots(monkeypatch, caplog):
    # dev + worst config: violations exist but startup proceeds with a WARNING.
    with caplog.at_level(logging.WARNING, logger="newlook_service"):
        _boot(
            monkeypatch,
            ENVIRONMENT="dev",
            GUARDS_ENABLED="true",
            RATELIMIT_IP_SALT=DEV_IP_SALT_DEFAULT,
            CAPTCHA_PROVIDER="noop",
        )
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert any("GUARD-CONFIG AUDIT" in r.getMessage() for r in warnings)
    # A5: the warning lists names, not the salt value.
    assert all(DEV_IP_SALT_DEFAULT not in r.getMessage() for r in warnings)


def test_production_default_share_secret_blocks_startup(monkeypatch):
    # A real salt + captcha but the dev share secret must still fail closed in prod (B5).
    with pytest.raises(RuntimeError) as ei:
        _boot(
            monkeypatch,
            ENVIRONMENT="production",
            GUARDS_ENABLED="true",
            RATELIMIT_IP_SALT="a-unique-prod-secret",
            CAPTCHA_PROVIDER="turnstile",
            SHARE_SIGNING_SECRET=DEV_SHARE_SECRET_DEFAULT,
        )
    msg = str(ei.value)
    assert "share_signing_secret" in msg
    assert DEV_SHARE_SECRET_DEFAULT not in msg  # A5: name only, never the value


def test_guards_disabled_skips_audit_at_startup(monkeypatch):
    # Production + worst config but guards OFF -> audit returns nothing, boots fine.
    _boot(
        monkeypatch,
        ENVIRONMENT="production",
        GUARDS_ENABLED="false",
        RATELIMIT_IP_SALT=DEV_IP_SALT_DEFAULT,
        CAPTCHA_PROVIDER="noop",
    )


# --- secure-by-default: anything NOT an explicit dev/test env fails closed --------------
# Closes the redteam financial-DoS gap: the old check was case-sensitive `== "production"`,
# so "Production"/"PROD"/"staging"/a typo/an unset value all slipped through with a warning.


@pytest.mark.parametrize("env_value", ["Production", "PROD", "staging", "prdo", "", "live"])
def test_non_dev_environment_blocks_startup(monkeypatch, env_value):
    with pytest.raises(RuntimeError) as ei:
        _boot(
            monkeypatch,
            ENVIRONMENT=env_value,
            GUARDS_ENABLED="true",
            RATELIMIT_IP_SALT="a-unique-prod-secret",
            CAPTCHA_PROVIDER="noop",
        )
    assert "captcha_provider" in str(ei.value)


@pytest.mark.parametrize("env_value", ["dev", "development", "DEV", "test", "local", "ci"])
def test_dev_like_environment_warns_but_boots(monkeypatch, caplog, env_value):
    with caplog.at_level(logging.WARNING, logger="newlook_service"):
        _boot(
            monkeypatch,
            ENVIRONMENT=env_value,
            GUARDS_ENABLED="true",
            RATELIMIT_IP_SALT=DEV_IP_SALT_DEFAULT,
            CAPTCHA_PROVIDER="noop",
        )
    assert any(
        "GUARD-CONFIG AUDIT" in r.getMessage()
        for r in caplog.records
        if r.levelno == logging.WARNING
    )
