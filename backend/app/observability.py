"""Sentry 에러 모니터링 (P0-E). DSN 게이트: DSN 없으면 no-op(dev/CI 무영향).

A5/#9 핵심: Sentry 이벤트에 셀피 이미지·base64·요청 body·평문 클라이언트 IP·민감 헤더를 절대
보내지 않는다. 두 겹으로 막는다:
  1) sentry_sdk.init 옵션 — send_default_pii=False(IP/쿠키 미전송) + max_request_body_size="never"
     (요청 body 미첨부 → base64 이미지가 애초에 안 붙음).
  2) before_send=scrub_event — 그 위에 방어적으로 body·민감 헤더·IP를 한 번 더 제거.
"""

from __future__ import annotations

import logging
from typing import Optional

from app.config import Settings

logger = logging.getLogger("newlook_service.observability")

# A5: 이벤트에서 무조건 떼어낼 헤더(소문자 비교). device id/캡차 토큰/IP/인증/쿠키.
_SENSITIVE_HEADERS = {
    "x-device-id",
    "x-captcha-token",
    "x-forwarded-for",
    "authorization",
    "cookie",
}


def scrub_event(event: dict, _hint: Optional[dict] = None) -> Optional[dict]:
    """before_send 훅: 요청 body + 민감 헤더 + 클라이언트 IP 를 이벤트에서 제거(A5).

    순수 dict→dict (sentry import 불필요 → 단위 테스트 가능). SDK 자체 옵션 위의 심층 방어.
    url/method/User-Agent 등 디버깅에 안전한 메타는 남긴다.
    """
    req = event.get("request")
    if isinstance(req, dict):
        # 셀피 base64 는 body 로 들어온다 → 절대 전송 금지.
        req.pop("data", None)
        req.pop("cookies", None)
        # WSGI/ASGI env 는 REMOTE_ADDR(클라이언트 IP)를 담을 수 있다 → 제거.
        req.pop("env", None)
        headers = req.get("headers")
        if isinstance(headers, dict):
            for name in list(headers):
                if name.lower() in _SENSITIVE_HEADERS:
                    headers.pop(name, None)
    user = event.get("user")
    if isinstance(user, dict):
        user.pop("ip_address", None)
    return event


def init_sentry(settings: Settings) -> bool:
    """DSN 이 있으면 Sentry 초기화. 반환: 초기화했으면 True, 아니면(no-op) False.

    DSN 미설정 → 즉시 False(sentry-sdk import 조차 안 함 → dev/CI/테스트 무영향).
    sentry-sdk 미설치인데 DSN 만 있으면 경고 후 no-op(부팅을 막지 않는다 — 모니터링은 보조).
    """
    dsn = (settings.sentry_dsn or "").strip()
    if not dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        logger.warning("SENTRY_DSN set but sentry-sdk not installed; skipping Sentry init")
        return False

    sentry_sdk.init(
        dsn=dsn,
        environment=settings.environment,
        send_default_pii=False,          # IP/쿠키/헤더 기본 미전송
        max_request_body_size="never",   # 요청 body(=base64 이미지) 절대 미첨부
        before_send=scrub_event,         # 그 위 심층 방어 스크럽
        traces_sample_rate=0.0,          # 에러만 — 성능 트레이싱 비용 0
    )
    logger.info("Sentry initialized (environment=%s)", settings.environment)
    return True
