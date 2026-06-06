"""ProgressService — C3 single-transaction state updates with optimistic locking.

PRD §8 / §6: level, total_xp, total_score, streak_days are mutated only here, and only
inside ONE transaction per logical event (scan created / quest completed / check-in), so
the four fields can never drift apart.

Concurrency (C3 "optimistic lock"): User.version_id is a SQLAlchemy version_id_col. When
two sessions load the same User and both commit, the second flush raises
StaleDataError. Callers should catch ProgressConflict and retry.

Score/XP split (PRD §6):
  * total_xp / level  = ACTION progress (check-ins, quest completion). Fast, user-driven.
  * total_score       = mirror of the engine's slow, honest groomed-state score.
Level is a pure function of total_xp + completed quest count (level_for).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from app.models._mixins import utcnow
from app.models.progress import RoutineCheckin
from app.models.quest import Quest
from app.models.user import User

# Tunable game constants (kept here, not in the engine — XP is decoupled from score).
XP_PER_CHECKIN = 10
XP_PER_QUEST = 50
# 구매 루프 마일스톤 XP (핸드오프 §8: "구매확인·배송확인으로 XP는 오름" — 4주 죽은구간 대응).
# 각 (유저,제품,액션)은 UNIQUE라 한 번만 적재 → XP도 자연히 1회만(파밍 불가).
XP_PER_PURCHASE_CONFIRM = 20
XP_PER_DELIVERY_CONFIRM = 30
# Level curve: every 100 XP-equivalent (xp + 50*completed_quests) = +1 level, from 1.
_XP_PER_LEVEL = 100


def level_progress(total_xp: int, completed_quests: int) -> tuple[int, int]:
    """현재 레벨 안에서의 XP 진척 (XP 바용): (레벨 내 누적 XP, 레벨 폭). 순수 함수.

    level_for와 같은 points 정의(total_xp + 50*완료퀘스트)를 써서 바와 레벨이 어긋나지 않게 한다.
    """
    points = total_xp + XP_PER_QUEST * completed_quests
    return points % _XP_PER_LEVEL, _XP_PER_LEVEL


class ProgressConflict(RuntimeError):
    """Raised when an optimistic-lock collision happens (C3). Caller may retry."""


@dataclass(frozen=True)
class CheckinResult:
    """Outcome of a routine check-in. `already_done_today` is True when this check-in TYPE was
    already logged earlier in the same UTC day — an idempotent no-op (0 XP, no duplicate row),
    NOT an error. The honest, farm-proof cap: a type earns XP at most once per day (§6.2 —
    "매일 소량 XP", you don't wash your face 100×/day)."""

    checkin: RoutineCheckin | None
    xp_awarded: int
    already_done_today: bool


def _start_of_utc_day(now: datetime) -> datetime:
    """00:00 UTC of `now`'s date — the boundary for the per-type daily XP cap. Naive inputs
    are assumed UTC (DB rows are tz-aware, but some SQLite paths hand back naive values)."""
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return datetime.combine(now.date(), time.min, tzinfo=timezone.utc)


def level_for(total_xp: int, completed_quests: int) -> int:
    """Level = f(total_xp, completed quest count) — PRD §6. Min level 1."""
    points = total_xp + XP_PER_QUEST * completed_quests
    return 1 + points // _XP_PER_LEVEL


class ProgressService:
    """Wraps all C3 mutations. One method == one transaction == one logical event."""

    def __init__(self, session: Session) -> None:
        self._s = session

    # --- internals -------------------------------------------------------

    def _completed_quest_count(self, user_id: str) -> int:
        return (
            self._s.execute(
                select(func.count())
                .select_from(Quest)
                .where(Quest.user_id == user_id, Quest.status == "done")
            ).scalar_one()
        )

    def _flush(self) -> None:
        """Flush pending mutations, translating an optimistic-lock collision into
        ProgressConflict. Called BEFORE the level-recompute SELECT so the version
        check fires here (inside the guard) rather than as an uncaught autoflush
        triggered by that SELECT. After a clean flush the session is no longer
        dirty, so the subsequent SELECT's autoflush is a no-op.
        """
        try:
            self._s.flush()
        except StaleDataError as exc:  # version_id mismatch
            self._s.rollback()
            raise ProgressConflict(str(exc)) from exc

    def _commit(self) -> None:
        """Commit, translating an optimistic-lock collision into ProgressConflict."""
        try:
            self._s.commit()
        except StaleDataError as exc:  # version_id mismatch
            self._s.rollback()
            raise ProgressConflict(str(exc)) from exc

    def _recompute_level(self, user: User) -> None:
        user.level = level_for(user.total_xp, self._completed_quest_count(user.id))

    def commit(self) -> None:
        """Public commit, translating an optimistic-lock collision into ProgressConflict.

        Used by multi-step endpoints (e.g. /api/checkin) that call a record_* method with
        commit=False, then fold in the fun-loop grants, then commit the whole event ONCE
        (C3 single transaction).
        """
        self._commit()

    # --- public events ---------------------------------------------------

    def record_scan(self, user: User, *, total_score: int) -> User:
        """A new Scan landed: refresh the mirrored engine score + last_scan_at.

        total_score is the engine's overall_score (action XP is untouched here — a scan
        is not itself an XP action; the *quest completion* that follows is).
        """
        user.total_score = total_score
        user.last_scan_at = utcnow()
        self._flush()
        self._recompute_level(user)
        self._commit()
        return user

    def complete_quest(self, user: User, quest: Quest) -> User:
        """Mark a quest done and award XP — all in one transaction.

        Idempotent: completing an already-done quest awards nothing (guards double XP).
        """
        if quest.status == "done":
            return user
        quest.status = "done"
        quest.completed_at = utcnow()
        user.total_xp += XP_PER_QUEST
        self._flush()
        self._recompute_level(user)
        self._commit()
        return user

    def award_action_xp(self, user: User, *, xp: int, commit: bool = True) -> User:
        """행동 마일스톤 XP 지급(구매/배송 확인 등). 점수(total_score)와 무관, 액션 XP만 올린다.

        호출부가 '새 이벤트일 때만'(멱등 UNIQUE 신규 적재) 호출해 1회만 지급되게 보장한다.
        commit=False면 호출부가 같은 트랜잭션(C3)에서 단일 commit을 소유한다.
        """
        if xp <= 0:
            return user
        user.total_xp += xp
        self._flush()
        self._recompute_level(user)
        if commit:
            self._commit()
        return user

    def record_checkin(
        self, user: User, *, checkin_type: str, commit: bool = True
    ) -> CheckinResult:
        """Daily routine check-in: award XP (capped), advance the streak — one txn (C3).

        XP DAILY CAP (anti-farm, redteam fix): a given `checkin_type` earns XP at most ONCE
        per UTC day. A repeat of the SAME type the same day is an idempotent no-op — 0 XP, no
        duplicate row, no streak change — returned as `already_done_today=True` (success, not
        an error). This caps a user's daily XP at (#distinct types) × XP_PER_CHECKIN, which is
        honest ("you don't wash 100×/day") and removes the spam-to-level exploit.

        The STREAK still advances on the FIRST check-in of a NEW day (any type) via the
        existing `_next_streak` logic, independent of the per-type XP cap: a same-day repeat
        leaves the streak untouched (already counted today), a new day's first check-in (of
        any not-yet-done-today type) extends it.

        `commit=False` lets the /api/checkin endpoint fold the subsequent collection-card +
        reward grants into the SAME transaction (C3) and own the single commit. Standalone
        callers (commit=True, default) keep one method == one transaction.
        """
        now = utcnow()
        day_start = _start_of_utc_day(now)

        # Already did THIS type today? -> idempotent no-op (0 XP, no new row). The streak is
        # untouched: today is already counted, so this never resets/extends it.
        already = self._s.scalar(
            select(func.count())
            .select_from(RoutineCheckin)
            .where(
                RoutineCheckin.user_id == user.id,
                RoutineCheckin.type == checkin_type,
                RoutineCheckin.created_at >= day_start,
            )
        )
        if already:
            return CheckinResult(checkin=None, xp_awarded=0, already_done_today=True)

        checkin = RoutineCheckin(
            user_id=user.id, type=checkin_type, xp_awarded=XP_PER_CHECKIN
        )
        self._s.add(checkin)

        user.total_xp += XP_PER_CHECKIN
        user.streak_days = self._next_streak(user, now)
        user.last_checkin_at = now
        self._flush()
        self._recompute_level(user)
        if commit:
            self._commit()
        return CheckinResult(
            checkin=checkin, xp_awarded=XP_PER_CHECKIN, already_done_today=False
        )

    @staticmethod
    def _next_streak(user: User, now) -> int:
        """Streak logic: same calendar day = no change; next day = +1; gap = reset to 1."""
        last = user.last_checkin_at
        if last is None:
            return 1
        last_day = last.date()
        today = now.date()
        if today == last_day:
            return user.streak_days  # already counted today
        if today - last_day == timedelta(days=1):
            return user.streak_days + 1
        return 1  # gap broke the streak
