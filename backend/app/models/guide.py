"""Guide + GuideStep (§8) — first-party how-to content.

CONSTRAINT #7: bodies are our own text/diagrams. There is deliberately NO external
embed / video url column — re-hosting YouTube/web content is out of scope (v0). An
optional `illust_ref` points at a *first-party* illustration asset only.

The eyebrow guide is the critical-path first win (PRD §7.2 — full 6-step version).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Optional

from sqlalchemy import ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.taxonomy import Axis


class Guide(PkMixin, TimestampMixin, Base):
    __tablename__ = "guides"
    __table_args__ = (UniqueConstraint("code", name="uq_guides_code"),)

    axis_id: Mapped[str] = mapped_column(
        ForeignKey("axes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)

    axis: Mapped["Axis"] = relationship(back_populates="guides")
    steps: Mapped[list["GuideStep"]] = relationship(
        back_populates="guide",
        order_by="GuideStep.step_no",
        cascade="all, delete-orphan",
    )


class GuideStep(PkMixin, TimestampMixin, Base):
    __tablename__ = "guide_steps"
    __table_args__ = (
        UniqueConstraint("guide_id", "step_no", name="uq_guide_steps_guide_step"),
    )

    guide_id: Mapped[str] = mapped_column(
        ForeignKey("guides.id", ondelete="CASCADE"), nullable=False, index=True
    )
    step_no: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    # First-party illustration reference only (nullable). NOT an external embed url.
    illust_ref: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)

    guide: Mapped["Guide"] = relationship(back_populates="steps")
