"""SQLAlchemy engine + session factory (STAGE 0).

DATABASE_URL is env-driven so SQLite-now / Postgres-later needs no code change.
No ORM models exist yet (STAGE 2 step ①); `Base` is the empty baseline that Alembic
and future model modules will attach to.

IMPORTANT (constraint #9 / A5): no image bytes are ever persisted. Future tables store
only derived scores + observation text, never the selfie.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


@event.listens_for(Engine, "connect")
def _enforce_sqlite_foreign_keys(dbapi_connection, connection_record) -> None:
    """SQLite ignores FK constraints unless PRAGMA foreign_keys=ON is set per
    connection. Without this, ondelete=RESTRICT/CASCADE is a silent no-op under
    SQLite, so tests would give false confidence vs Postgres (which enforces).
    Gated on the dbapi type so it never fires for Postgres connections.
    """
    if isinstance(dbapi_connection, sqlite3.Connection):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


class Base(DeclarativeBase):
    """Declarative base for all ORM models (none defined yet)."""


def _make_engine():
    url = get_settings().database_url
    # check_same_thread is a SQLite-only quirk; harmless to gate on the scheme.
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    return create_engine(url, connect_args=connect_args, future=True)


engine = _make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


def get_session() -> Iterator[Session]:
    """FastAPI dependency yielding a scoped session."""
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
