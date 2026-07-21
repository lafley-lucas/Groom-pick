"""Service settings — all values come from env (A4: no hardcoded keys/model ids).

`.env` is loaded for local dev via pydantic-settings. In CI/prod the same names are
read straight from the process environment.

Note: VISION_CLIENT / VISION_MODEL / GEMINI_API_KEY are consumed by the *engine*
(via its own env reads); we surface them here only so the service can echo non-secret
diagnostics and so a single .env drives both layers. We deliberately do NOT expose the
API key through any settings accessor that gets serialized.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

# Bridge .env -> os.environ so the ENGINE is driven by the SAME .env as the service.
# The engine reads its config (VISION_CLIENT / VISION_MODEL / GEMINI_API_KEY) straight
# from os.environ, but pydantic-settings below only populates THIS Settings object, not
# os.environ. Without this bridge the engine never sees the service .env: it falls back to
# its own built-in gemini default with no key and 500s on the first real (non-mock) scan.
# This realizes the "a single .env drives both layers" contract noted in the module
# docstring. We point at backend/.env explicitly (relative to this file, not the CWD) so it
# works no matter where uvicorn was launched from, and removes the need for the
# `uvicorn --env-file` flag. load_dotenv does NOT override already-set process env
# (override defaults False), so a real deployment's process env still wins over .env.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

# The intentionally-weak dev IP salt. Shared with app.guards.audit so the audit and the
# default stay in lock-step (one source of truth — no string drift between them).
DEV_IP_SALT_DEFAULT = "dev-only-change-me"

# The intentionally-weak dev share-card signing secret (B5). Same lock-step pattern as the
# IP salt: app.guards.audit checks against THIS constant so a real env must override it
# before the share-card HMAC means anything (otherwise anyone could forge a token).
DEV_SHARE_SECRET_DEFAULT = "dev-share-secret-change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",  # engine-owned vars (GEMINI_API_KEY etc.) may also live in .env
    )

    # Deployment environment, driven by ENVIRONMENT. Conceptually dev | test | production.
    # Only "production" makes the guard-config audit fail-closed at startup (see
    # app.guards.audit + the lifespan in app.main); dev/test only WARN. Default "dev".
    environment: str = "dev"

    database_url: str = "sqlite:///./data/newlook.db"
    frontend_origin: str = "http://localhost:5173"

    # Echoed for diagnostics only (non-secret). The key itself is never modeled here.
    vision_client: str = "mock"
    vision_model: str = "gemini-2.5-flash-lite"

    # --- 사진 트랙 스위치(리커트 전환 핸드오프 F-6). 삭제 아님 — 코드 보존, 진입만 차단. ---
    # False면 /api/scan이 503(photo_disabled) → Gemini vision 호출 경로 완전 차단(CP-9 비용 0).
    # Phase 2 사진-타입 융합 재개 시 PHOTO_ENABLED=true 로 되살린다. 기본 OFF(안전 기본값).
    photo_enabled: bool = False

    # --- Infra guards (STAGE 2 step ②, B3). Default ON; env can disable for dev/tests. ---
    # Master switch. MUST default True (B3 "default ON"). Set GUARDS_ENABLED=false only
    # in trusted dev/CI to skip rate-limit/captcha/cost enforcement.
    guards_enabled: bool = True

    # Rate-limit windows are per UTC calendar day (B3: session 5/day, IP 20/day).
    ratelimit_per_session_per_day: int = 5
    ratelimit_per_ip_per_day: int = 20
    # Onboarding write cap, per IP, per UTC day (redteam high gap). The onboarding writes
    # (/api/session, /api/intake, /api/intake/{id}/convert) create User/Intake rows but
    # spend no vision budget, so the vision rate-limit above never throttled them. Without
    # this an attacker rotating the (spoofable, anonymous) X-Device-Id could bloat the DB
    # via bots. IP is the real cap here; device session caps are useless against rotation.
    # Lenient: a normal user does ~3 writes (session + intake + convert). Separate counter
    # from the vision limit (key prefix "write_ip:" vs "ip:").
    ratelimit_writes_per_ip_per_day: int = 60
    # Salt for hashing client IPs before they ever touch storage/logs (PIPA: no plaintext
    # IP at rest). Override in every real env; the dev default is intentionally weak.
    ratelimit_ip_salt: str = DEV_IP_SALT_DEFAULT
    # Only honor X-Forwarded-For behind a trusted proxy (else clients can spoof it to
    # dodge the IP limit). Default False = use Request.client.host.
    trust_forwarded_for: bool = False

    # Captcha: noop (dev default, always passes) | turnstile (Cloudflare, 정식 오픈) | recaptcha (stub).
    captcha_provider: str = "noop"
    # Cloudflare Turnstile server-side secret (captcha_provider=turnstile). Backend-only — the
    # SITE key (public) lives in the frontend (VITE_TURNSTILE_SITE_KEY), never the secret. Empty
    # while provider=turnstile is a misconfig: the audit fails-closed in production (audit_guard_config).
    turnstile_secret_key: str = ""

    # Cost guard. Per-scan cost is an *estimate* used only to alarm/cap, never billed.
    cost_per_scan_usd_estimate: float = 0.005
    cost_alarm_daily_usd: float = 5.0
    # Hard stop fires at cost_alarm_daily_usd * this multiplier (default 2x = $10/day).
    cost_cap_hard_multiplier: float = 2.0

    # --- Share card (STAGE 2 step ⑧, B5). HMAC secret that signs the opaque share token. ---
    # A tampered/forged token is rejected on read because its HMAC won't match. The token
    # carries band-label deltas + level + date ONLY (M5/§6.3) — never an absolute score,
    # never an image, never PII. Override in every real env; the dev default is intentionally
    # weak and is rejected at startup in production (audit_guard_config + the lifespan).
    share_signing_secret: str = DEV_SHARE_SECRET_DEFAULT

    # --- Sentry 에러 모니터링 (P0-E). 비어 있으면 no-op(dev/CI). A5: 이미지·base64·평문 IP·
    # 민감 헤더는 app.observability.scrub_event + init 옵션으로 절대 미전송. ---
    sentry_dsn: str = ""

    # --- Supabase Auth (Phase 2 카카오 로그인). 백엔드는 anon 키로 토큰만 검증한다.
    # service_role 은 여기서 안 쓴다(토큰 검증엔 불필요; DB는 직접 SQLAlchemy로 접근).
    # 비어 있으면 /api/auth/link 가 503(auth_not_configured) — 키 넣기 전엔 로그인 비활성. ---
    supabase_url: str = ""
    supabase_anon_key: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
