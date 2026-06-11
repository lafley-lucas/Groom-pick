"""Phase 2 — 카카오 로그인 계정 연결 (POST /api/auth/link). ZERO real network.

verify_auth_token(Supabase 호출)을 모킹해 네트워크 없이 계약을 검증한다:
  * 유효 토큰 → 200 linked + 기기 유저에 auth_user_id 도장 + 닉네임 반환;
  * 무효 토큰 → 401; 설정 미입력 → 503; device id 없음 → 400; 토큰 너무 짧음 → 422.
A5: access_token 은 검증에만 쓰고 저장/로깅 안 한다(엔드포인트는 user id만 영속).
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.main as main
import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base, get_session
from app.main import create_app
from app.models.user import User
from app.services.supabase_auth import AuthNotConfigured, AuthUser


@pytest.fixture
def ctx():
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
        yield TestClient(app), TestingSession
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def test_valid_token_links_account(ctx, monkeypatch):
    c, S = ctx

    async def fake_verify(token):
        assert token == "valid-token-123"
        return AuthUser(id="supa-uid-1", nickname="민준", avatar_url="https://img/x.png")

    monkeypatch.setattr(main, "verify_auth_token", fake_verify)

    r = c.post(
        "/api/auth/link",
        headers={"X-Device-Id": "dev-auth"},
        json={"access_token": "valid-token-123"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["linked"] is True
    assert body["nickname"] == "민준"

    # 기기 유저에 auth_user_id 가 도장찍혔는지 확인.
    s = S()
    try:
        user = s.scalar(select(User).where(User.device_id == "dev-auth"))
        assert user is not None and user.auth_user_id == "supa-uid-1"
    finally:
        s.close()


def test_relink_same_account_is_idempotent(ctx, monkeypatch):
    c, S = ctx

    async def fake_verify(token):
        return AuthUser(id="supa-uid-1", nickname="민준", avatar_url=None)

    monkeypatch.setattr(main, "verify_auth_token", fake_verify)
    hdr = {"X-Device-Id": "dev-idem"}
    body = {"access_token": "valid-token-123"}
    assert c.post("/api/auth/link", headers=hdr, json=body).status_code == 200
    # Linking the SAME account again on the same device is a no-op success, not a 409.
    assert c.post("/api/auth/link", headers=hdr, json=body).status_code == 200


def test_rebind_to_different_account_conflicts(ctx, monkeypatch):
    c, _ = ctx
    hdr = {"X-Device-Id": "dev-rebind"}

    async def verify_a(token):
        return AuthUser(id="supa-uid-A", nickname=None, avatar_url=None)

    monkeypatch.setattr(main, "verify_auth_token", verify_a)
    assert c.post(
        "/api/auth/link", headers=hdr, json={"access_token": "token-aaaaa"}
    ).status_code == 200

    # A different account trying to claim a device already linked to account A -> 409.
    async def verify_b(token):
        return AuthUser(id="supa-uid-B", nickname=None, avatar_url=None)

    monkeypatch.setattr(main, "verify_auth_token", verify_b)
    r = c.post("/api/auth/link", headers=hdr, json={"access_token": "token-bbbbb"})
    assert r.status_code == 409
    assert r.json()["error"] == "already_linked"


def test_invalid_token_401(ctx, monkeypatch):
    c, _ = ctx

    async def fake_verify(token):
        return None

    monkeypatch.setattr(main, "verify_auth_token", fake_verify)
    r = c.post(
        "/api/auth/link",
        headers={"X-Device-Id": "dev-auth2"},
        json={"access_token": "bad-token-xxxxx"},
    )
    assert r.status_code == 401


def test_not_configured_503(ctx, monkeypatch):
    c, _ = ctx

    async def fake_verify(token):
        raise AuthNotConfigured()

    monkeypatch.setattr(main, "verify_auth_token", fake_verify)
    r = c.post(
        "/api/auth/link",
        headers={"X-Device-Id": "dev-auth3"},
        json={"access_token": "any-token-xxxxx"},
    )
    assert r.status_code == 503


def test_requires_device_id(ctx):
    c, _ = ctx
    r = c.post("/api/auth/link", json={"access_token": "token-xxxxxxx"})
    assert r.status_code == 400


def test_rejects_malformed_device_id(ctx):
    c, _ = ctx
    # Oversized (> String(64)) and bad-charset device ids are 400, not a Postgres 500
    # or a polluted DB row.
    for bad in ["x" * 65, "has space", "drop;table", "a/b/c"]:
        r = c.post(
            "/api/auth/link",
            headers={"X-Device-Id": bad},
            json={"access_token": "token-xxxxxxx"},
        )
        assert r.status_code == 400, bad
        assert r.json()["error"] == "invalid_device_id"


def test_rejects_too_short_token(ctx):
    c, _ = ctx
    r = c.post(
        "/api/auth/link", headers={"X-Device-Id": "dev-auth4"}, json={"access_token": "x"}
    )
    assert r.status_code == 422
