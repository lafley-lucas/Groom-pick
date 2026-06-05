"""Captcha guard tests (B3 / G3). ZERO network: VISION_CLIENT=mock.

Asserts:
  * noop provider passes with no token (dev default).
  * a failing provider -> 403 {"error": "captcha_failed"}.

The failing provider is injected via dependency override so no real captcha network is
ever touched (B3: provider stubs are unwired in v0).
"""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.config import get_settings
from app.db import Base, get_session
from app.guards.captcha import CaptchaError
from app.guards.deps import verify_captcha
from app.main import create_app

_IMG = base64.b64encode(b"not-a-real-image").decode("ascii")


def _migrated_session_override():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    return _override, engine


@pytest.fixture
def guarded_app(monkeypatch):
    monkeypatch.setenv("GUARDS_ENABLED", "true")
    monkeypatch.setenv("CAPTCHA_PROVIDER", "noop")
    get_settings.cache_clear()
    override, engine = _migrated_session_override()
    app = create_app()
    app.dependency_overrides[get_session] = override
    try:
        yield app
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        get_settings.cache_clear()


def test_noop_passes_with_no_token(guarded_app):
    client = TestClient(guarded_app)
    r = client.post(
        "/api/scan",
        json={"image": _IMG, "media_type": "image/jpeg"},
        headers={"X-Device-Id": "dev-cap"},
    )
    assert r.status_code == 200, r.text


def test_failing_provider_returns_403(guarded_app):
    async def _always_fail() -> None:
        raise __import__("fastapi").HTTPException(
            status_code=403, detail={"error": "captcha_failed"}
        )

    # Override the captcha dependency with one that rejects, mirroring what a real
    # provider does on an invalid token — no network involved.
    guarded_app.dependency_overrides[verify_captcha] = _always_fail
    client = TestClient(guarded_app)
    r = client.post(
        "/api/scan",
        json={"image": _IMG, "media_type": "image/jpeg"},
        headers={"X-Device-Id": "dev-cap2"},
    )
    assert r.status_code == 403
    assert r.json() == {"error": "captcha_failed"}


def test_captcha_error_maps_to_403_via_real_dep(monkeypatch):
    """Exercise the REAL verify_captcha path: a stub provider that raises CaptchaError
    must surface as 403, proving the dep's try/except + status mapping (not just an
    override)."""
    from app.guards import captcha as captcha_mod

    class _RejectVerifier:
        provider = "test-reject"

        def verify(self, token):
            raise CaptchaError(self.provider)

    monkeypatch.setenv("GUARDS_ENABLED", "true")
    monkeypatch.setenv("CAPTCHA_PROVIDER", "noop")  # provider name irrelevant; we patch builder
    get_settings.cache_clear()
    monkeypatch.setattr(
        captcha_mod, "build_captcha_verifier", lambda provider: _RejectVerifier()
    )
    # deps.py imported build_captcha_verifier by name, so patch it there too.
    from app.guards import deps as deps_mod

    monkeypatch.setattr(deps_mod, "build_captcha_verifier", lambda provider: _RejectVerifier())

    override, engine = _migrated_session_override()
    app = create_app()
    app.dependency_overrides[get_session] = override
    try:
        client = TestClient(app)
        r = client.post(
            "/api/scan",
            json={"image": _IMG, "media_type": "image/jpeg"},
            headers={"X-Device-Id": "dev-cap3"},
        )
        assert r.status_code == 403
        assert r.json() == {"error": "captcha_failed"}
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
        get_settings.cache_clear()
