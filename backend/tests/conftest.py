"""Test fixtures — force the engine into mock mode BEFORE it is imported.

The engine reads VISION_CLIENT at call time via build_default_client(), so setting it
here guarantees every test path is network-free (no API key, no live quota burn).
"""

from __future__ import annotations

import os
import tempfile
from contextlib import contextmanager

# Must be set before any test imports analyze_selfie / builds the default client.
os.environ.setdefault("VISION_CLIENT", "mock")
os.environ.setdefault("DATABASE_URL", "sqlite:///./data/test_newlook.db")

# Guards default OFF in the test process so suites that don't exercise B3 (walking
# skeleton, data model) need no migrated counter tables. The guard suite
# (test_guards_*.py) flips GUARDS_ENABLED on per-test against an in-memory migrated DB.
# Production default stays True (config.Settings.guards_enabled).
os.environ.setdefault("GUARDS_ENABLED", "false")

# 사진 트랙은 prod 기본 OFF(PHOTO_ENABLED=false, 리커트 전환 핸드오프 F-6)지만, /api/scan을
# 실구동하는 기존 스캔 스위트는 켜진 상태를 전제한다 → 테스트 프로세스는 ON으로 고정.
# 플래그 자체를 검증하는 테스트는 per-test monkeypatch로 끈다(get_settings.cache_clear 필요).
os.environ.setdefault("PHOTO_ENABLED", "true")

# Pin the rate-limit knobs to the code defaults (config.Settings) so the test process is
# isolated from a developer's local backend/.env, which config loads into os.environ via its
# load_dotenv bridge. Without this, a raised local override (e.g. for unthrottled manual
# demo, RATELIMIT_PER_SESSION_PER_DAY=1000) would leak in and make the guard suite's
# "6th session call is 429" / "21st IP call is 429" assertions fail. Per-test monkeypatch
# still overrides these (setdefault only fills when unset).
os.environ.setdefault("RATELIMIT_PER_SESSION_PER_DAY", "5")
os.environ.setdefault("RATELIMIT_PER_IP_PER_DAY", "20")
os.environ.setdefault("RATELIMIT_WRITES_PER_IP_PER_DAY", "60")

# 테스트는 절대 운영 Sentry로 보고하지 않는다. backend/.env의 SENTRY_DSN이 load_dotenv로 섞여
# 들어오면, guard-config 감사·비용 상한 같은 '일부러 실패시키는' 테스트가 운영 이슈로 쌓인다
# (2026-12-11 주간 리포트 12건 전부 이 경로였다). setdefault가 아니라 강제로 비워서, 로컬 .env가
# 있어도 init_sentry가 no-op이 되게 한다(config.load_dotenv는 이미 설정된 값을 덮지 않음).
os.environ["SENTRY_DSN"] = ""


@contextmanager
def file_backed_db():
    """Yield (session_override, SessionFactory) bound to a fresh temp-file SQLite.

    Tests that drive the FULL /api/scan handler through the REAL mock engine must use a
    file-backed DB rather than an in-memory StaticPool: the handler awaits the vision call
    and then resumes DB work, and SQLite in-memory + StaticPool mishandles that
    flush-across-await sequence (rows appear to vanish, causing spurious StaleDataError /
    "no such table"). A file DB behaves exactly like production. Tests that stub
    analyze_selfie can keep using in-memory StaticPool.
    """
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.models  # noqa: F401  register models on Base.metadata
    from app.db import Base

    path = tempfile.mktemp(suffix=".db")
    engine = create_engine(f"sqlite:///{path}", future=True)
    Base.metadata.create_all(engine)
    SessionFactory = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override():
        s = SessionFactory()
        try:
            yield s
        finally:
            s.close()

    try:
        yield _override, SessionFactory
    finally:
        engine.dispose()
        try:
            os.remove(path)
        except OSError:
            pass
