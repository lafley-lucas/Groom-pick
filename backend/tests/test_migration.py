"""Alembic migration round-trip test (covers completion criterion #1 in-process).

Runs `upgrade head` then `downgrade base` against a temp SQLite file via the Alembic
Python API, and asserts the migration creates exactly the tables the models declare.
This exercises the same migration that `alembic upgrade head` runs from the CLI, so the
suite catches drift between the hand-written migration and the ORM metadata.
"""

from __future__ import annotations

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect

import app.models  # noqa: F401
from app.db import Base

_EXPECTED_TABLES = {
    "sectors",
    "axes",
    "users",
    "intakes",
    "scans",
    "guides",
    "guide_steps",
    "products",
    "quests",
    "recommendations",
    "routine_checkins",
    # STAGE 2 step ② infra-guard counters (B3)
    "rate_counters",
    "cost_counters",
    # STAGE 2 steps ⑥/⑦ fun mechanics (0003 migration, M3)
    "collection_cards",
    "awarded_rewards",
    # STAGE 2 step ⑧ share cards (0004 migration, B5)
    "share_cards",
    # STAGE 2 step ⑨ retention/fun/edu logging (0005 migration)
    "analytics_events",
    # STAGE 2 F4.4 locked-axis demand signal (0006 migration)
    "axis_notify_requests",
    # Phase 4-2 purchase->revisit pickup loop (0011 migration, handoff v2.1 §2.3)
    "user_product_actions",
}


def _alembic_config(db_url: str) -> Config:
    backend = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend / "migrations"))
    cfg.set_main_option("sqlalchemy.url", db_url)
    return cfg


def _assert_schema(db_url: str) -> None:
    engine = create_engine(db_url)
    try:
        tables = set(inspect(engine).get_table_names()) - {"alembic_version"}
        assert tables == _EXPECTED_TABLES
        # Migration schema matches what the models declare (table-name level).
        assert _EXPECTED_TABLES <= set(Base.metadata.tables.keys())
    finally:
        engine.dispose()


def _assert_empty(db_url: str) -> None:
    engine = create_engine(db_url)
    try:
        remaining = set(inspect(engine).get_table_names()) - {"alembic_version"}
        assert remaining == set()
    finally:
        engine.dispose()


def test_migration_upgrade_creates_expected_schema(tmp_path, monkeypatch):
    db_file = tmp_path / "migr.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    # env.py reads DATABASE_URL via the cached Settings; point it at the temp DB and
    # clear the cache so env.py picks up this URL rather than the dev/test default.
    monkeypatch.setenv("DATABASE_URL", db_url)
    from app.config import get_settings

    get_settings.cache_clear()

    cfg = _alembic_config(db_url)
    try:
        command.upgrade(cfg, "head")
        _assert_schema(db_url)
        command.downgrade(cfg, "base")
        _assert_empty(db_url)
    finally:
        # Don't leak the temp URL into other tests' cached settings.
        get_settings.cache_clear()
