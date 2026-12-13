"""Sentry 스크러버 테스트 (P0-E). A5/#9: Sentry 이벤트에 셀피 이미지·base64·요청 body·
평문 클라이언트 IP·민감 헤더(device id/captcha token/forwarded-for)가 절대 안 실리는지.

ZERO network: scrub_event 는 순수 dict→dict 함수라 sentry-sdk 설치/네트워크 없이 검증한다.
init_sentry 는 DSN 없으면 no-op(import 조차 안 함)인 것만 확인.
"""

from __future__ import annotations

from app.config import Settings
from app.observability import init_sentry, scrub_event


def test_scrub_removes_request_body_base64_image():
    # 셀피 base64 는 요청 body 로 들어온다 — Sentry 이벤트에 절대 실리면 안 된다.
    event = {"request": {"url": "http://x/api/scan", "method": "POST", "data": "AAAAbase64image"}}
    out = scrub_event(event, None)
    assert "data" not in out["request"]
    # 디버깅에 안전한 메타(url/method)는 남는다.
    assert out["request"]["url"] == "http://x/api/scan"
    assert out["request"]["method"] == "POST"


def test_scrub_removes_sensitive_headers():
    event = {
        "request": {
            "headers": {
                "X-Device-Id": "dev-123",
                "X-Captcha-Token": "ts-tok",
                "X-Forwarded-For": "1.2.3.4",
                "Authorization": "Bearer x",
                "Cookie": "a=b",
                "User-Agent": "Mozilla",  # 안전 — 남는다
            }
        }
    }
    out = scrub_event(event, None)
    headers = out["request"]["headers"]
    assert "X-Device-Id" not in headers
    assert "X-Captcha-Token" not in headers
    assert "X-Forwarded-For" not in headers
    assert "Authorization" not in headers
    assert "Cookie" not in headers
    assert headers["User-Agent"] == "Mozilla"


def test_scrub_removes_client_ip():
    event = {"user": {"ip_address": "203.0.113.7", "id": "u1"}, "request": {"env": {"REMOTE_ADDR": "203.0.113.7"}}}
    out = scrub_event(event, None)
    assert "ip_address" not in out["user"]
    assert "env" not in out["request"]


def test_scrub_is_safe_on_minimal_event():
    # request/user 가 없어도 깨지지 않는다(방어).
    event = {"exception": {"values": []}}
    assert scrub_event(event, None) == {"exception": {"values": []}}


def test_init_sentry_is_noop_without_dsn():
    # DSN 없으면 초기화 안 함(dev/CI 무영향). sentry-sdk 미설치여도 안전.
    s = Settings(_env_file=None, sentry_dsn="")
    assert init_sentry(s) is False


def test_test_process_never_reports_to_production_sentry():
    # 회귀 방지: 로컬 backend/.env에 SENTRY_DSN이 있어도 테스트 프로세스의 앱은 Sentry를 켜지 않는다.
    # (conftest가 SENTRY_DSN을 강제로 비움 — 2026-12-11 테스트 실패 12건이 운영 이슈로 쌓였던 경로)
    import sentry_sdk

    from app.main import create_app

    assert Settings().sentry_dsn == ""
    create_app()
    assert not sentry_sdk.get_client().is_active()
