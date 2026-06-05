"""Product + Recommendation (§8, §7).

CONSTRAINT #5 (load-bearing): there is NO ad / sponsorship / pay-to-play / paid-rank
column on either table. A "verified item only" catalog has no place to put a paid
weight, so v1 cannot quietly switch one on. Recommendation.rank is purely deterministic
(see ranking service / recommendation_rules.json), never bid-driven.

§7.3: Product stores `price_band` (a coarse bracket string) ONLY — never an exact
price. Exact prices go stale and break trust; the real price lives behind source_url.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Optional

from sqlalchemy import Boolean, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.scan import Scan
    from app.models.taxonomy import Axis

# Coarse brackets only (§7.3). No exact KRW value is ever stored.
PRICE_BANDS = ("budget", "mid", "premium")


class Product(PkMixin, TimestampMixin, Base):
    __tablename__ = "products"

    name: Mapped[str] = mapped_column(String(128), nullable=False)
    # Category matches recommendation_rules.json target categories.
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    price_band: Mapped[str] = mapped_column(String(16), nullable=False)  # §7.3 — band only
    source_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # link-out
    rating: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_starter: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    edu_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # 30s why/how

    # NOTE: intentionally no ad_weight / sponsored / paid_rank column (#5).

    recommendations: Mapped[list["Recommendation"]] = relationship(back_populates="product")


class Recommendation(PkMixin, TimestampMixin, Base):
    __tablename__ = "recommendations"
    __table_args__ = (
        # One product appears at most once per (scan, axis).
        UniqueConstraint("scan_id", "axis_id", "product_id", name="uq_reco_scan_axis_product"),
    )

    scan_id: Mapped[str] = mapped_column(
        ForeignKey("scans.id", ondelete="CASCADE"), nullable=False, index=True
    )
    axis_id: Mapped[str] = mapped_column(
        ForeignKey("axes.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    product_id: Mapped[str] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Deterministic order (1 = top). Never bid-driven (#5).
    rank: Mapped[int] = mapped_column(Integer, nullable=False)

    scan: Mapped["Scan"] = relationship()
    axis: Mapped["Axis"] = relationship()
    product: Mapped["Product"] = relationship(back_populates="recommendations")
