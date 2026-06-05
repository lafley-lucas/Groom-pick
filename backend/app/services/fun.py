"""Fun-loop grants (STAGE 2 step ⑦, PRD §6.2/§6.3, M3) — collection cards + rewards.

This module centralizes the *deterministic* fun-mechanic grants so the endpoints stay thin
and every grant obeys the same rules:

  * D4 — purely DETERMINISTIC. There is NO `random`/RNG anywhere. The "surprise" reward is a
    FIXED schedule (streak day 7 / 30), NOT a probabilistic loot-box (§6.2 "조작적·도박적
    느낌 금지, 긍정 톤만" — the persona has appearance anxiety, so gambling framing is banned).
  * B2 — no LLM. State in, grant out.
  * Append-only + IDEMPOTENT. Re-running on the same state grants nothing new; the DB unique
    constraints ((user,code) / (user,kind,period_key)) are the structural backstop.
  * C3 — these functions operate WITHIN the caller's transaction. They `flush()` to surface
    the unique constraint but NEVER `commit()`; ProgressService / the endpoint owns the commit
    so the whole event (xp + streak + cards + rewards) lands atomically.

Hard constraints reflected here:
  * #4 additive — a card/reward is only ever EARNED; nothing in this module can subtract a
    card, level, score, or streak. There is no penalty path.
  * #6 no comparison — every grant is computed from the user's OWN state (own created_at /
    own streak). No function reads or references another user; no leaderboard can be built.
  * #9 / A5 — no image, no observation text, no PII. Cards/rewards carry only opaque string
    codes + timestamps. Nothing here is ever logged with user content.
"""

from __future__ import annotations

from datetime import datetime, time, timezone

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models._mixins import utcnow
from app.models.rewards import AwardedReward, CollectionCard
from app.models.user import User

# --- Collection-card codes (closed set). Each is granted at most once per user (first
#     engagement only — the (user, code) unique constraint enforces it structurally). ---
CARD_FIRST_SCAN = "first_scan"
CARD_FIRST_EYEBROW_QUEST = "first_eyebrow_quest"
CARD_FIRST_ROUTINE = "first_routine"
COLLECTION_CARD_CODES = (
    CARD_FIRST_SCAN,
    CARD_FIRST_EYEBROW_QUEST,
    CARD_FIRST_ROUTINE,
)

# --- Reward schedule (deterministic, §6.2). Streak anniversaries are a FIXED list; the
#     "surprise" is in the message, never in the probability (anti-gambling). ---
SURPRISE_STREAK_DAYS = (7, 30)


def _start_of_utc_day(now: datetime) -> datetime:
    """00:00 UTC of `now`'s date. Single source of the UTC-day boundary used for daily caps
    and the weekly-milestone bucket. Accepts naive datetimes by assuming UTC (DB rows are
    stored tz-aware, but SQLite can hand back naive values on some paths)."""
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return datetime.combine(now.date(), time.min, tzinfo=timezone.utc)


def grant_collection_card(session: Session, user: User, code: str) -> bool:
    """Grant the 도감 card `code` to `user` if not already earned. Idempotent.

    Returns True iff a NEW card row was created (so the endpoint can surface a "new card!"
    celebration). check-then-insert covers the common path; the (user, code) unique
    constraint is the race backstop — an IntegrityError is swallowed as "already earned".

    Does NOT commit (C3 — caller owns the transaction).
    """
    existing = session.scalar(
        select(CollectionCard).where(
            CollectionCard.user_id == user.id, CollectionCard.code == code
        )
    )
    if existing is not None:
        return False

    card = CollectionCard(user_id=user.id, code=code)
    try:
        # SAVEPOINT (C3): a lost race must roll back ONLY this INSERT, never the caller's
        # in-flight checkin/XP/streak. A bare session.rollback() here would discard the legit
        # checkin too (the whole /api/checkin transaction), silently losing the user's XP and
        # breaking their streak. begin_nested() scopes the rollback to this one INSERT.
        with session.begin_nested():
            session.add(card)
            session.flush()
    except IntegrityError:
        # Lost a race (or a stale read): the card already exists. The savepoint rollback already
        # undid the failed INSERT; the outer transaction is intact. A5: nothing logged.
        return False
    return True


def _has_reward(session: Session, user: User, kind: str, period_key: str) -> bool:
    return (
        session.scalar(
            select(AwardedReward).where(
                AwardedReward.user_id == user.id,
                AwardedReward.kind == kind,
                AwardedReward.period_key == period_key,
            )
        )
        is not None
    )


def _grant_reward(
    session: Session, user: User, kind: str, period_key: str
) -> AwardedReward | None:
    """Insert one AwardedReward if (user, kind, period_key) is new. Idempotent; returns the
    new row or None. The unique constraint is the structural backstop against a double-pay."""
    if _has_reward(session, user, kind, period_key):
        return None
    reward = AwardedReward(user_id=user.id, kind=kind, period_key=period_key)
    try:
        # SAVEPOINT (C3): scope a lost-race rollback to this INSERT only, so the caller's
        # in-flight checkin transaction (xp + streak) survives a duplicate-reward collision.
        with session.begin_nested():
            session.add(reward)
            session.flush()
    except IntegrityError:
        return None
    return reward


def evaluate_rewards(session: Session, user: User) -> list[AwardedReward]:
    """Deterministically grant any milestone / surprise rewards the user's CURRENT state has
    earned but not yet been paid. Idempotent — calling twice on the same state grants once.

    Returns the list of NEWLY granted rewards (possibly empty) so the endpoint can celebrate.

      * weekly_milestone — "관리 1주 졸업" (§6.2). period_key = f"week:{weeks}" where
        weeks = (today - created_at.date()).days // 7. We grant only the CURRENT week index
        (the most recent crossed boundary), once, when weeks >= 1. A user who returns after a
        long gap is paid the current week's milestone, not every skipped one (no retroactive
        flood) — additive (#4), and the unique key keeps it idempotent.
      * surprise — streak anniversaries (§6.2). For each n in SURPRISE_STREAK_DAYS, grant
        period_key=f"streak:{n}" when streak_days >= n. Fixed schedule, never probabilistic.

    No commit (C3); the caller's transaction owns it.
    """
    granted: list[AwardedReward] = []
    now = utcnow()

    # weekly_milestone — based on the user's own tenure (#6: own past only). created_at is
    # tz-aware; normalize to a UTC date for the day delta.
    created = user.created_at
    if created is not None:
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        weeks = (now.date() - created.date()).days // 7
        if weeks >= 1:
            reward = _grant_reward(
                session, user, "weekly_milestone", f"week:{weeks}"
            )
            if reward is not None:
                granted.append(reward)

    # surprise — streak anniversaries (deterministic, NOT random). Grant every threshold the
    # current streak has reached and not yet been paid (so a fresh streak that already crossed
    # 7 on first evaluation is paid streak:7 once).
    for n in SURPRISE_STREAK_DAYS:
        if user.streak_days >= n:
            reward = _grant_reward(session, user, "surprise", f"streak:{n}")
            if reward is not None:
                granted.append(reward)

    return granted
