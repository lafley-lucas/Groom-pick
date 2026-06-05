"""Fun-mechanics persistence (STAGE 2 steps ⑥⑦, PRD §6.2/§6.3, M3).

Two tiny tables that make the daily loop feel rewarding WITHOUT any dark-pattern:

  * CollectionCard  — a "도감" entry earned the FIRST time a user engages a category
    (e.g. first eyebrow quest, first skin check-in). One row per (user, code); the unique
    constraint makes "first time only" structural, not best-effort.
  * AwardedReward   — a ledger of milestone / surprise rewards already granted. The unique
    (user_id, kind, period_key) makes every grant IDEMPOTENT: the same weekly period or the
    same streak-anniversary can never be paid twice (D4 — fixed deterministic schedule, NO
    RNG, so there is nothing loot-box / gambling about it; M3 positive tone only).

Hard constraints reflected structurally:
  * #6  — there is NO column referencing another user; rewards compare you only to your own
          past (streak/period). No leaderboard/ranking surface can be built from this.
  * #4  — rewards are additive ("you earned"), never a penalty; nothing here can subtract.
  * #9/A5 — no image, no observation text, no PII. Only opaque codes + timestamps.
"""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin, utcnow

if TYPE_CHECKING:
    from app.models.user import User

# Reward kinds (closed set; validated in app code, stored as portable strings).
REWARD_KINDS = ("weekly_milestone", "surprise")


class CollectionCard(PkMixin, TimestampMixin, Base):
    """A 도감 card the user has unlocked. `code` identifies WHAT was unlocked (e.g.
    'first_eyebrow', 'first_skin'); first-engagement only via the unique (user, code)."""

    __tablename__ = "collection_cards"
    __table_args__ = (
        UniqueConstraint("user_id", "code", name="uq_collection_user_code"),
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code: Mapped[str] = mapped_column(String(48), nullable=False)
    earned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    user: Mapped["User"] = relationship(back_populates="collection_cards")


class AwardedReward(PkMixin, TimestampMixin, Base):
    """Ledger entry for an idempotent reward grant. (user_id, kind, period_key) is unique so
    a deterministic schedule (weekly period / streak anniversary) is paid exactly once."""

    __tablename__ = "awarded_rewards"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "kind", "period_key", name="uq_awarded_user_kind_period"
        ),
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    # Deterministic bucket key (e.g. "week:3" or "streak:7"). NEVER an RNG value (D4).
    period_key: Mapped[str] = mapped_column(String(48), nullable=False)
    awarded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    user: Mapped["User"] = relationship(back_populates="awarded_rewards")
