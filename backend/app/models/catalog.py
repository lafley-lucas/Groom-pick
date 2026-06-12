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
    # v2.1 §2.1: axis(eyebrow|skin) + tier(T1|T2|T3) drive catalog selection (call-site resolves
    # products by category+tier for the skin plan; eyebrow uses the recommendation service).
    axis: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    # Category matches recommendation_rules.json + SKIN_CATEGORIES.
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    tier: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)  # T1 | T2 | T3
    # v2.1 §2.1: price_band is now a DISPLAY string ("₩900"); price_krw is the sort/filter int.
    # (mj v2.1 spec + style mockups show prices — supersedes the old band-only §7.3. The
    # load-bearing #5 "no paid rank / no sponsorship" column stays absent.)
    price_band: Mapped[Optional[str]] = mapped_column(String(48), nullable=True)
    price_krw: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    source_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # link-out
    vendor: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)  # 판매처 표시용
    review_signal: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)  # '★4.5/2,375'
    rating: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_starter: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    edu_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # 30s why/how
    score100: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # 큐레이션 점수
    # 제품 미리보기 썸네일(작업 5). 자가호스팅 경로(/products/*.jpg) 또는 외부 URL. 없으면 NULL →
    # 프론트 카드가 썸네일 없이 텍스트 레이아웃으로 그린다(graceful). 광고/유료노출과 무관(#5).
    image_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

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
