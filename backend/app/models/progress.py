"""RoutineCheckin (§8) — the daily action loop.

Each check-in (wash / toner / ...) awards a little XP so the user is rewarded daily even
when the engine score sits still during the 4-week skin window (PRD §6 — XP/score split).
XP application + streak update happen via ProgressService in the SAME transaction (C3).
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.user import User

CHECKIN_TYPES = ("wash", "toner", "moisturizer", "sunscreen", "trim")


class RoutineCheckin(PkMixin, TimestampMixin, Base):
    __tablename__ = "routine_checkins"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    xp_awarded: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    user: Mapped["User"] = relationship(back_populates="checkins")
