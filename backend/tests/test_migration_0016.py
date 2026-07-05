"""0016: products에 slot 카탈로그 컬럼 6종 + 인덱스 추가(가산.scan 무손상).

Uses the same harness pattern as test_migration.py: env.py reads DATABASE_URL via the
cached Settings and overwrites whatever sqlalchemy.url the Config was given, so the temp
DB URL must go through the env var (+ cache-clear), not just Config.set_main_option.
"""
from __future__ import annotations

from pathlib import Path

from sqlalchemy import create_engine, inspect
from alembic.config import Config
from alembic import command


def _alembic_config(db_url: str) -> Config:
    backend = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend / "migrations"))
    cfg.set_main_option("sqlalchemy.url", db_url)
    return cfg


def test_upgrade_head_adds_slot_columns(tmp_path, monkeypatch):
    db = tmp_path / "mig.db"
    url = f"sqlite:///{db.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", url)
    from app.config import get_settings

    get_settings.cache_clear()
    try:
        cfg = _alembic_config(url)
        command.upgrade(cfg, "head")
        insp = inspect(create_engine(url))
        cols = {c["name"] for c in insp.get_columns("products")}
        assert {"slot_id", "routing_code", "brand", "axis_oildry", "axis_sens", "ingredients"} <= cols
        idx = {i["name"] for i in insp.get_indexes("products")}
        assert "idx_products_slot" in idx
    finally:
        get_settings.cache_clear()


def test_model_has_slot_fields():
    from app.models.catalog import Product

    for f in ("slot_id", "routing_code", "brand", "axis_oildry", "axis_sens", "ingredients"):
        assert hasattr(Product, f)
