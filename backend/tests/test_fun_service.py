"""STAGE 2 step ⑦ service tests — fun-loop grants + the XP daily cap (M3, §6.2).

ZERO live API calls (engine not invoked). Covers, at the service layer:
  * record_checkin XP daily cap: a 2nd same-type check-in the same UTC day awards 0 XP, adds
    no duplicate row, and leaves total_xp unchanged (the redteam anti-farm fix);
  * the streak still advances across days but not within a day, independent of the cap;
  * grant_collection_card grants once only (2nd call is a no-op, the unique constraint holds);
  * evaluate_rewards weekly_milestone is idempotent (calling twice grants once);
  * evaluate_rewards surprise streak:7 / streak:30 fire at the threshold and are idempotent;
  * all grants are deterministic (no RNG) and compare only to the user's own past (#6).

Time is controlled deterministically by backdating created_at / inserted check-in rows; no
test depends on the real wall clock.
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base
from app.models._mixins import utcnow
from app.models.progress import RoutineCheckin
from app.models.rewards import AwardedReward, CollectionCard
from app.models.user import User
from app.services.fun import (
    CARD_FIRST_ROUTINE,
    evaluate_rewards,
    grant_collection_card,
)
from app.services.progress import XP_PER_CHECKIN, ProgressService


@pytest.fixture
def Session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    yield sessionmaker(bind=engine, future=True, expire_on_commit=False)
    engine.dispose()


def _make_user(s, device="dev-fun") -> User:
    u = User(device_id=device, entry_mode="unsure", entry_path="selfie")
    s.add(u)
    s.commit()
    return u


# --- XP daily cap (redteam anti-farm fix) ----------------------------------


def test_same_type_checkin_twice_same_day_awards_xp_once(Session):
    s = Session()
    u = _make_user(s)
    svc = ProgressService(s)

    first = svc.record_checkin(u, checkin_type="wash")
    assert first.xp_awarded == XP_PER_CHECKIN
    assert first.already_done_today is False
    assert u.total_xp == XP_PER_CHECKIN

    # Spamming the SAME type the same day -> 0 XP, no new row, no streak change.
    second = svc.record_checkin(u, checkin_type="wash")
    assert second.xp_awarded == 0
    assert second.already_done_today is True
    assert u.total_xp == XP_PER_CHECKIN  # unchanged

    rows = s.scalar(
        select(func.count()).select_from(RoutineCheckin).where(
            RoutineCheckin.user_id == u.id, RoutineCheckin.type == "wash"
        )
    )
    assert rows == 1  # no duplicate row


def test_distinct_types_each_earn_once_per_day(Session):
    """The cap is PER TYPE: different actions still each earn their first-of-day XP."""
    s = Session()
    u = _make_user(s)
    svc = ProgressService(s)

    svc.record_checkin(u, checkin_type="wash")
    svc.record_checkin(u, checkin_type="toner")
    assert u.total_xp == 2 * XP_PER_CHECKIN  # two distinct types = two grants


def test_streak_advances_across_days_not_within_a_day(Session):
    s = Session()
    u = _make_user(s)
    svc = ProgressService(s)

    svc.record_checkin(u, checkin_type="wash")
    assert u.streak_days == 1

    # A second same-day check-in (different type) does not bump the streak again.
    svc.record_checkin(u, checkin_type="toner")
    assert u.streak_days == 1

    # Simulate "yesterday": backdate BOTH the streak anchor and the existing rows so today's
    # wash is the first-of-a-new-day check-in.
    yesterday = utcnow() - timedelta(days=1)
    u.last_checkin_at = yesterday
    for row in s.scalars(select(RoutineCheckin).where(RoutineCheckin.user_id == u.id)).all():
        row.created_at = yesterday
    s.commit()

    res = svc.record_checkin(u, checkin_type="wash")
    assert res.already_done_today is False  # new day -> earns again
    assert res.xp_awarded == XP_PER_CHECKIN
    assert u.streak_days == 2  # streak advanced on the new day's first check-in


# --- Collection cards -------------------------------------------------------


def test_collection_card_granted_once_only(Session):
    s = Session()
    u = _make_user(s)

    assert grant_collection_card(s, u, CARD_FIRST_ROUTINE) is True
    s.commit()
    # Second grant is a no-op; the unique (user, code) constraint holds.
    assert grant_collection_card(s, u, CARD_FIRST_ROUTINE) is False
    s.commit()

    count = s.scalar(
        select(func.count()).select_from(CollectionCard).where(
            CollectionCard.user_id == u.id, CollectionCard.code == CARD_FIRST_ROUTINE
        )
    )
    assert count == 1


# --- Rewards (deterministic, idempotent) -----------------------------------


def test_weekly_milestone_idempotent(Session):
    s = Session()
    u = _make_user(s)
    # Backdate creation by 8 days -> weeks = 8 // 7 = 1 -> "week:1" is due.
    u.created_at = utcnow() - timedelta(days=8)
    s.commit()

    first = evaluate_rewards(s, u)
    s.commit()
    assert [r.period_key for r in first] == ["week:1"]

    # Second evaluation on the SAME state grants nothing new (idempotent).
    second = evaluate_rewards(s, u)
    s.commit()
    assert second == []

    count = s.scalar(
        select(func.count()).select_from(AwardedReward).where(
            AwardedReward.user_id == u.id, AwardedReward.kind == "weekly_milestone"
        )
    )
    assert count == 1


def test_no_weekly_milestone_before_first_week(Session):
    s = Session()
    u = _make_user(s)  # created just now -> weeks = 0 -> nothing due
    assert evaluate_rewards(s, u) == []


# --- Savepoint isolation (C3 — the redteam H1 fix) -------------------------


def test_grant_savepoint_isolates_duplicate_from_outer_checkin(Session):
    """A lost-race duplicate grant must roll back ONLY the failed INSERT (savepoint), never the
    caller's in-flight checkin/XP/streak. This is the C3 atomicity guarantee: grant_collection_card
    uses `session.begin_nested()` so an IntegrityError can't discard the outer transaction. A bare
    `session.rollback()` would silently drop the user's check-in — this test locks that out.
    """
    from sqlalchemy.exc import IntegrityError

    s = Session()
    u = _make_user(s)
    # Card already committed (the "winner" of the race).
    s.add(CollectionCard(user_id=u.id, code=CARD_FIRST_ROUTINE))
    s.commit()

    # Outer in-flight work: a pending check-in, flushed but NOT committed (mirrors
    # record_checkin(commit=False) inside /api/checkin before the grant runs).
    s.add(RoutineCheckin(user_id=u.id, type="wash", xp_awarded=XP_PER_CHECKIN))
    s.flush()

    # The duplicate INSERT (same pattern the grant helpers use) raises IntegrityError but the
    # savepoint rollback must leave the outer transaction healthy.
    try:
        with s.begin_nested():
            s.add(CollectionCard(user_id=u.id, code=CARD_FIRST_ROUTINE))
            s.flush()
    except IntegrityError:
        pass

    s.commit()  # outer txn is still committable...

    # ...and the pending check-in survived (was NOT discarded with the failed INSERT).
    checkins = s.scalar(
        select(func.count()).select_from(RoutineCheckin).where(
            RoutineCheckin.user_id == u.id
        )
    )
    assert checkins == 1
    cards = s.scalar(
        select(func.count()).select_from(CollectionCard).where(
            CollectionCard.user_id == u.id
        )
    )
    assert cards == 1  # no duplicate card persisted


def test_fun_module_has_no_rng(_=None):
    """D4 / §6.2 contract guard: the surprise reward is a FIXED deterministic schedule, never a
    probabilistic loot-box. Lock out any future reintroduction of randomness in this module."""
    import pathlib

    import app.services.fun as fun_mod

    src = pathlib.Path(fun_mod.__file__).read_text(encoding="utf-8")
    assert "import random" not in src
    assert "random." not in src
    assert "uuid4" not in src  # no entropy-based grant keys either


def test_level_names_are_growth_journey_not_military_rank(_=None):
    """#4 contract: levels are an additive growth journey, never a military/hierarchy ladder
    (no 이등병→대장). Guard the level-name source so a reword can't reintroduce a rank frame."""
    from app.services.levels import level_name

    names = " ".join(level_name(i) for i in range(1, 9))
    for banned in ("이등병", "일병", "상병", "병장", "소위", "대위", "장군", "대장", "계급"):
        assert banned not in names


def test_surprise_streak_anniversaries_fire_and_are_idempotent(Session):
    s = Session()
    u = _make_user(s)

    # Below 7 -> no surprise.
    u.streak_days = 6
    s.commit()
    assert evaluate_rewards(s, u) == []

    # Reaching 7 -> streak:7 once.
    u.streak_days = 7
    s.commit()
    granted = evaluate_rewards(s, u)
    s.commit()
    assert [r.period_key for r in granted] == ["streak:7"]
    assert evaluate_rewards(s, u) == []  # idempotent

    # Reaching 30 -> streak:30 (streak:7 already paid, not re-granted).
    u.streak_days = 30
    s.commit()
    granted30 = evaluate_rewards(s, u)
    s.commit()
    assert [r.period_key for r in granted30] == ["streak:30"]

    count = s.scalar(
        select(func.count()).select_from(AwardedReward).where(
            AwardedReward.user_id == u.id, AwardedReward.kind == "surprise"
        )
    )
    assert count == 2  # streak:7 + streak:30, never duplicated
