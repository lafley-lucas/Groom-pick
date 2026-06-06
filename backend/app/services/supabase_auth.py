"""Supabase Auth 토큰 검증 (Phase 2 카카오 로그인).

프론트가 Supabase로 카카오 OAuth를 끝내면 access_token(JWT)을 받는다. 백엔드는 그 토큰을
Supabase의 `GET /auth/v1/user`로 검증하고(=위조 불가) Supabase user id + 표시용 닉네임/아바타를
돌려준다. 그 id를 기기 유저(User.auth_user_id)에 도장찍어 익명 진행을 계정에 귀속한다.

A5: access_token 은 절대 로깅/영속하지 않는다(검증에만 쓰고 버린다). DB엔 불투명 user id만 남고
닉네임/아바타는 응답으로만 흘러간다(저장 안 함). service_role 불필요 — anon 키로 검증만 한다.
"""

from __future__ import annotations

from dataclasses import dataclass

import httpx

from app.config import get_settings


class AuthNotConfigured(RuntimeError):
    """SUPABASE_URL / SUPABASE_ANON_KEY 가 비어 있어 로그인 검증을 못 하는 상태(503)."""


@dataclass(frozen=True)
class AuthUser:
    id: str
    nickname: str | None
    avatar_url: str | None


async def verify_token(access_token: str) -> AuthUser | None:
    """Supabase로 토큰 검증. 유효하면 AuthUser, 무효/네트워크실패면 None.

    설정이 비어 있으면 AuthNotConfigured(키 넣기 전 상태). access_token 은 헤더로만 보내고
    예외/로그에 절대 싣지 않는다(A5).
    """
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise AuthNotConfigured()

    url = settings.supabase_url.rstrip("/") + "/auth/v1/user"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                url,
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "apikey": settings.supabase_anon_key,
                },
            )
    except httpx.HTTPError:
        return None

    if resp.status_code != 200:
        return None
    data = resp.json()
    uid = data.get("id")
    if not uid:
        return None

    meta = data.get("user_metadata") or {}
    nickname = (
        meta.get("name")
        or meta.get("nickname")
        or meta.get("full_name")
        or meta.get("user_name")
    )
    avatar = meta.get("avatar_url") or meta.get("picture")
    return AuthUser(id=str(uid), nickname=nickname, avatar_url=avatar)
