"""Quest (§8).

type: 'instant' (eyebrow/sideburn — fast win) | 'tracking' (skin 4-week routine).
C4 expiry windows: instant = 14 days, tracking = 6 weeks. The expires_at value is set
by the service when a quest is created (helper below computes the default delta); the
column itself just persists it.

Links the originating scan, the target axis, an optional recommended product, and the
how_to_guide shown inline (PRD §7.2 accordion — no separate tab).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Optional

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin, utcnow

if TYPE_CHECKING:
    from app.models.catalog import Product
    from app.models.guide import Guide
    from app.models.scan import Scan
    from app.models.taxonomy import Axis
    from app.models.user import User

QUEST_TYPES = ("instant", "tracking")
QUEST_STATUSES = ("open", "done", "expired")

# C4 expiry windows.
INSTANT_TTL = timedelta(days=14)
TRACKING_TTL = timedelta(weeks=6)


def default_expiry(quest_type: str, *, from_time: Optional[datetime] = None) -> datetime:
    """C4: instant=14d, tracking=6w from creation."""
    base = from_time or utcnow()
    if quest_type == "instant":
        return base + INSTANT_TTL
    if quest_type == "tracking":
        return base + TRACKING_TTL
    raise ValueError(f"unknown quest type: {quest_type!r}")


class Quest(PkMixin, TimestampMixin, Base):
    __tablename__ = "quests"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    scan_id: Mapped[Optional[str]] = mapped_column(
        ForeignKey("scans.id", ondelete="SET NULL"), nullable=True, index=True
    )
    axis_id: Mapped[str] = mapped_column(
        ForeignKey("axes.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    product_id: Mapped[Optional[str]] = mapped_column(
        ForeignKey("products.id", ondelete="SET NULL"), nullable=True
    )
    how_to_guide_id: Mapped[Optional[str]] = mapped_column(
        ForeignKey("guides.id", ondelete="SET NULL"), nullable=True
    )

    type: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")
    completed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    expires_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Gate ④ (§11): first-view timestamp of the inline how-to guide. Stamped once (first
    # view wins) so we can split "guide-viewed users vs not" on quest-completion rate. NULL
    # = never viewed. Carries no content — just the moment of first view.
    guide_viewed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    user: Mapped["User"] = relationship(back_populates="quests")
    scan: Mapped[Optional["Scan"]] = relationship(back_populates="quests")
    axis: Mapped["Axis"] = relationship()
    product: Mapped[Optional["Product"]] = relationship()
    guide: Mapped[Optional["Guide"]] = relationship()
