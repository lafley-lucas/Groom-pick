"""Infra-guard persistence tables (STAGE 2 step ②, B3).

These are operational counters, NOT product data — they hold no image, no observation
text, no plaintext IP (#9 / A5 / PIPA). `RateCounter.key` is either `session:{device_id}`
or `ip:{salted_hash}`; the raw IP is hashed before it ever reaches a row.

Daily-window semantics: one row per (key, window_date). The window resets simply because
a new UTC day produces a new window_date, so old rows are inert (a cron can prune them).
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import Boolean, Date, Integer, PrimaryKeyConstraint, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class RateCounter(Base):
    """Per-(key, day) request counter for the rate limiter.

    Composite PK (key, window_date) makes the upsert race-safe at the DB level and keeps
    history queryable per day without a surrogate id. No TimestampMixin/PkMixin: this is
    an op counter, not an entity.
    """

    __tablename__ = "rate_counters"
    __table_args__ = (PrimaryKeyConstraint("key", "window_date", name="pk_rate_counters"),)

    # `session:{device_id}` or `ip:{salted_hash}` — never a plaintext IP (PIPA/A5).
    key: Mapped[str] = mapped_column(String(96), nullable=False)
    window_date: Mapped[date] = mapped_column(Date, nullable=False)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class CostCounter(Base):
    """Per-UTC-day accumulated estimated vision spend + alarm-fired latch.

    One row per day. `scan_count` * cost_per_scan_usd_estimate (config) gives the day's
    estimated USD. `alarm_fired` is the dedupe latch so the AlarmSink is hit at most once
    per day (B3: "alarm duplicate suppression").
    """

    __tablename__ = "cost_counters"

    window_date: Mapped[date] = mapped_column(Date, primary_key=True)
    scan_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    alarm_fired: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
