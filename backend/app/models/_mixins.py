"""Shared column primitives for the ORM models.

Kept portable on purpose: string UUID primary keys (no Postgres-only UUID type) and
timezone-aware UTC timestamps that round-trip on SQLite and Postgres alike.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, String
from sqlalchemy.orm import Mapped, mapped_column


def new_id() -> str:
    """Opaque, portable primary key. Not the engine's concern."""
    return uuid.uuid4().hex


def utcnow() -> datetime:
    """Timezone-aware UTC. Used for created_at and event timestamps (D7/D14 logging)."""
    return datetime.now(timezone.utc)


class PkMixin:
    """String UUID PK shared by every table (Postgres/SQLite portable)."""

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)


class TimestampMixin:
    """created_at present on every row for retention cohorting (§8 logging)."""

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
