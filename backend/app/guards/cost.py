"""Cost alarm + hard cap (B3).

Per UTC day we accumulate an *estimated* vision spend (scan_count *
cost_per_scan_usd_estimate). Two thresholds:
  * soft alarm at `cost_alarm_daily_usd` — NON-blocking; fires the AlarmSink once/day
    (deduped via CostCounter.alarm_fired) and lets the request through.
  * hard cap at `cost_alarm_daily_usd * cost_cap_hard_multiplier` — blocks further scans
    (caller maps to HTTP 503 cost_cap_exceeded).

Ordering contract (see main.py wiring): the cost guard counts the scan AFTER the vision
call succeeds, so a rejected/failed call costs nothing. The hard-cap pre-check is read
before the vision call so we don't pay for a scan that's already over the ceiling.

A5: the AlarmSink receives only aggregate numbers (date, count, usd). No image, no key,
no observation text.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Protocol, runtime_checkable

from sqlalchemy.orm import Session

from app.models.guards import CostCounter

logger = logging.getLogger("newlook_service.guards.cost")


class CostCapExceeded(Exception):
    """Raised when the day's estimated spend is at/over the hard cap. -> HTTP 503."""

    def __init__(self, *, day_usd: float, hard_cap_usd: float) -> None:
        super().__init__("daily cost hard cap reached")
        self.day_usd = day_usd
        self.hard_cap_usd = hard_cap_usd


@dataclass(frozen=True)
class CostAlarm:
    """Aggregate-only payload handed to an AlarmSink (A5: no per-request identifiers)."""

    window_date: date
    scan_count: int
    day_usd: float
    threshold_usd: float


@runtime_checkable
class AlarmSink(Protocol):
    def emit(self, alarm: CostAlarm) -> None:
        """Deliver the alarm (log line, webhook, pager...). Must not raise on the hot path."""
        ...


class LogAlarmSink:
    """Default sink: a single structured WARNING. Safe for prod until a webhook exists."""

    def emit(self, alarm: CostAlarm) -> None:
        logger.warning(
            "cost alarm: date=%s scans=%d est_usd=%.4f threshold_usd=%.2f",
            alarm.window_date,
            alarm.scan_count,
            alarm.day_usd,
            alarm.threshold_usd,
        )


class WebhookAlarmSink:
    """STUB. Not wired (no network in v0). Implement before enabling external alerting."""

    def __init__(self, url: str | None = None) -> None:
        self._url = url

    def emit(self, alarm: CostAlarm) -> None:
        raise NotImplementedError("WebhookAlarmSink is a stub and is not wired in v0")


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


class CostTracker:
    """Accumulates estimated daily spend; alarms once; hard-caps further scans."""

    def __init__(
        self,
        session: Session,
        sink: AlarmSink,
        *,
        cost_per_scan_usd: float,
        alarm_daily_usd: float,
        hard_multiplier: float,
    ) -> None:
        self._s = session
        self._sink = sink
        self._cost_per_scan = cost_per_scan_usd
        self._alarm_usd = alarm_daily_usd
        self._hard_usd = alarm_daily_usd * hard_multiplier

    def commit(self) -> None:
        """Persist the counter mutations made by this request's record_scan()."""
        self._s.commit()

    def _row(self, day: date) -> CostCounter:
        row = self._s.get(CostCounter, day)
        if row is None:
            row = CostCounter(window_date=day, scan_count=0, alarm_fired=False)
            self._s.add(row)
            self._s.flush()
        return row

    def check_hard_cap(self) -> None:
        """Pre-flight: raise CostCapExceeded if the day is already at/over the hard cap.

        Uses the count as-of-now (this request not yet counted). Once the day's spend has
        reached the ceiling, every further scan is blocked until the UTC day rolls over.
        """
        day = _utc_today()
        row = self._row(day)
        day_usd = row.scan_count * self._cost_per_scan
        if day_usd >= self._hard_usd:
            raise CostCapExceeded(day_usd=day_usd, hard_cap_usd=self._hard_usd)

    def record_scan(self) -> None:
        """Count one successful vision call; fire the soft alarm once if newly over.

        Called AFTER a successful vision call (failed calls cost nothing). The alarm is
        non-blocking: we emit and return, the request proceeds.
        """
        day = _utc_today()
        row = self._row(day)
        row.scan_count += 1
        self._s.flush()

        day_usd = row.scan_count * self._cost_per_scan
        if day_usd >= self._alarm_usd and not row.alarm_fired:
            row.alarm_fired = True  # latch BEFORE emitting so a sink error can't re-fire
            self._s.flush()
            self._sink.emit(
                CostAlarm(
                    window_date=day,
                    scan_count=row.scan_count,
                    day_usd=day_usd,
                    threshold_usd=self._alarm_usd,
                )
            )
