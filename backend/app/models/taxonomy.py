"""Sector + Axis master tables (§8).

Sector = top-level grouping (v0 seeds only 'face'). Axis = a groomed-state dimension
within a sector (v0 *seeds* only skin + eyebrow; sideburn/shave/nose_hair exist as
rows-to-be but are NOT seeded and carry is_validated=False so the result screen never
surfaces them — gate ① in §11 / PRD §6.1 "new axis not exposed before validated").

Constraint #3: an axis describes how *well-groomed* something is, never innate bone
structure. score_weight lets a guardrail axis (e.g. shave) count for less once seeded.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import Boolean, Float, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.guide import Guide


class Sector(PkMixin, TimestampMixin, Base):
    __tablename__ = "sectors"

    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(64), nullable=False)

    axes: Mapped[list["Axis"]] = relationship(back_populates="sector")


class Axis(PkMixin, TimestampMixin, Base):
    __tablename__ = "axes"
    __table_args__ = (UniqueConstraint("code", name="uq_axes_code"),)

    code: Mapped[str] = mapped_column(String(32), nullable=False)
    display_name: Mapped[str] = mapped_column(String(64), nullable=False)
    sector_id: Mapped[str] = mapped_column(
        ForeignKey("sectors.id", ondelete="RESTRICT"), nullable=False, index=True
    )

    # Gate ①: an axis is hidden from the result screen until its own golden-set +
    # felt_accuracy + reproducibility pass. v0 seeds skin/eyebrow as validated only.
    is_validated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Guardrail axes (e.g. shave) contribute less to the headline. v0 axes = 1.0.
    score_weight: Mapped[float] = mapped_column(Float, nullable=False, default=1.0)

    sector: Mapped["Sector"] = relationship(back_populates="axes")
    guides: Mapped[list["Guide"]] = relationship(back_populates="axis")
