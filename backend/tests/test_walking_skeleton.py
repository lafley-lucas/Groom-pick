"""Engine-wiring + app-boot smoke tests. ZERO live API calls (VISION_CLIENT=mock).

Covers the three things the wiring must prove:
  1. The engine is importable via its public surface and `analyze_selfie` is awaitable.
  2. A single mock-mode call returns a validated ScanResult through our gateway.
  3. The FastAPI app boots and /api/health + /api/scan respond.
(The temporary /api/scan/skeleton was removed in step ④; these now hit the real /api/scan.)
"""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base, get_session
from app.engine_gateway import ScanResult, analyze_selfie
from app.main import create_app

# Tiny non-empty payload. With VISION_CLIENT=mock the engine never decodes/sends it,
# so any base64 string is fine.
_FAKE_IMAGE_B64 = base64.b64encode(b"not-a-real-image").decode("ascii")


@pytest.fixture
def client() -> TestClient:
    # /api/scan now persists a derived Scan row, so bind to a fresh in-memory migrated DB
    # (guards stay OFF via conftest, so no captcha/rate-limit counters are needed).
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override_session():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app = create_app()
    app.dependency_overrides[get_session] = _override_session
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


async def test_analyze_selfie_mock_returns_scan_result() -> None:
    outcome = await analyze_selfie(_FAKE_IMAGE_B64, "image/jpeg")

    assert isinstance(outcome.result, ScanResult)
    assert outcome.result.is_face_visible is True
    assert 0 <= outcome.result.overall_score <= 100
    assert outcome.prompt_version  # recorded on every scan (A3)
    assert outcome.model == "mock"


def test_health_ok(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_scan_returns_result(client: TestClient) -> None:
    # Guards default OFF in conftest, so no captcha/rate-limit headers are needed; the real
    # /api/scan still requires a device id (subject the Scan attaches to).
    resp = client.post(
        "/api/scan",
        json={"image": _FAKE_IMAGE_B64, "media_type": "image/jpeg"},
        headers={"X-Device-Id": "dev-wire"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["is_face_visible"] is True
    assert body["branch"] == "S-First"
    assert {a["axis"] for a in body["axes"]} == {"eyebrow", "skin"}
    # A5: the response must NOT echo the image back.
    assert _FAKE_IMAGE_B64 not in resp.text


def test_scan_rejects_bad_media_type(client: TestClient) -> None:
    resp = client.post(
        "/api/scan",
        json={"image": _FAKE_IMAGE_B64, "media_type": "image/gif"},
        headers={"X-Device-Id": "dev-wire2"},
    )
    assert resp.status_code == 400
