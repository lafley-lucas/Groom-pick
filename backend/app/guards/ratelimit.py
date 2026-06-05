"""Rate limiter (B3): session 5/day + IP 20/day, per UTC calendar day.

Design notes:
  * `RateLimitStore` is a Protocol so the SQLite backing can be swapped for Redis later
    with zero call-site changes (B3 "interface swappable; no queue/Redis now").
  * The IP is salted-hashed BEFORE it reaches the store (`hash_ip`) so no plaintext IP is
    ever persisted or logged (PIPA / A5).
  * "No device id" is handled by the CALLER (the FastAPI dependency): it simply skips the
    session check and applies the IP limit only (lenient mode — never reject on a missing
    header).

A5: the only identifiers that reach storage/logs are opaque keys (`session:{device_id}`,
`ip:{hash}`, `write_ip:{hash}`) and integer counts. Never an image, never observation text.
"""

from __future__ import annotations

import hashlib
from datetime import date, datetime, timezone
from typing import Protocol, runtime_checkable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.guards import RateCounter


class RateLimitExceeded(Exception):
    """Raised when a key is over its daily budget. Carries only safe metadata."""

    def __init__(self, *, scope: str, limit: int) -> None:
        # NOTE: deliberately does NOT carry the raw key/device/IP — keep exception text
        # safe to log. scope is "session" | "ip".
        super().__init__(f"rate limit exceeded ({scope})")
        self.scope = scope
        self.limit = limit


def hash_ip(raw_ip: str, salt: str) -> str:
    """Salted SHA-256 of a client IP. The plaintext IP never leaves this function."""
    digest = hashlib.sha256(f"{salt}:{raw_ip}".encode("utf-8")).hexdigest()
    return digest[:32]  # 128 bits of the digest is plenty to avoid collisions here


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


@runtime_checkable
class RateLimitStore(Protocol):
    """Storage seam for per-(key, day) counters. Redis impl can drop in later."""

    def increment(self, key: str, window_date: date) -> int:
        """Atomically bump the counter for (key, window_date) and return the new value."""
        ...


class SqliteRateLimitStore:
    """SQLAlchemy-backed counter store (works on SQLite now, Postgres later).

    Atomicity: increment runs inside the caller's session transaction. The composite PK
    (key, window_date) means a concurrent insert collides at the DB rather than silently
    double-counting; under our single-process dev/test load a read-modify-write is fine.
    Redis would replace this with an INCR + EXPIRE.
    """

    def __init__(self, session: Session) -> None:
        self._s = session

    def increment(self, key: str, window_date: date) -> int:
        row = self._s.get(RateCounter, (key, window_date))
        if row is None:
            row = RateCounter(key=key, window_date=window_date, count=1)
            self._s.add(row)
        else:
            row.count += 1
        self._s.flush()
        return row.count


class RateLimiter:
    """Applies the daily budgets. Pure policy over a RateLimitStore."""

    def __init__(
        self,
        store: RateLimitStore,
        *,
        per_session_per_day: int,
        per_ip_per_day: int,
        writes_per_ip_per_day: int = 60,
    ) -> None:
        self._store = store
        self._session_limit = per_session_per_day
        self._ip_limit = per_ip_per_day
        self._write_ip_limit = writes_per_ip_per_day

    def check_session(self, device_id: str) -> None:
        """Count + enforce the session budget. Raises RateLimitExceeded if over."""
        count = self._store.increment(f"session:{device_id}", _utc_today())
        if count > self._session_limit:
            raise RateLimitExceeded(scope="session", limit=self._session_limit)

    def check_ip(self, hashed_ip: str) -> None:
        """Count + enforce the IP budget. Raises RateLimitExceeded if over.

        `hashed_ip` must already be salted-hashed by the caller (hash_ip)."""
        count = self._store.increment(f"ip:{hashed_ip}", _utc_today())
        if count > self._ip_limit:
            raise RateLimitExceeded(scope="ip", limit=self._ip_limit)

    def check_write_ip(self, hashed_ip: str) -> None:
        """Count + enforce the onboarding-write budget for an IP. Over -> RateLimitExceeded.

        Separate counter from check_ip (vision): the key prefix is `write_ip:` so a write
        burst never drains the scan budget and vice-versa. `hashed_ip` must already be
        salted-hashed by the caller (hash_ip)."""
        count = self._store.increment(f"write_ip:{hashed_ip}", _utc_today())
        if count > self._write_ip_limit:
            raise RateLimitExceeded(scope="write_ip", limit=self._write_ip_limit)
