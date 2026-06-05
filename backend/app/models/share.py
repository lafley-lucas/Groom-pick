"""ShareCard (STAGE 2 step ⑧, PRD §6.3 / §10 step 8, B5).

One row per minted "개선 자랑" card. The row stores the OPAQUE signed token (the HMAC over
the band-delta payload) + metadata — and nothing else. There is deliberately:

  * NO image / base64 column (#9/A5),
  * NO score column (#1/M5 — the payload inside the token is band labels + level + date only),
  * NO column referencing another user (#6 — a card is your own improvement, not a comparison).

`revoked` lets a card be turned off later (GET /api/share/{token} returns 410 if revoked).
The token itself is self-verifying, so the row is only needed for revocation + auditing; the
read endpoint still re-verifies the HMAC (B5) rather than trusting the stored row blindly.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import Boolean, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.user import User


class ShareCard(PkMixin, TimestampMixin, Base):
    __tablename__ = "share_cards"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # The scan that anchored the card (the "after" of the before/after). FK, not cascade-
    # specific beyond the user cascade; kept for auditing which scan minted the card.
    scan_id: Mapped[str] = mapped_column(
        ForeignKey("scans.id", ondelete="CASCADE"), nullable=False
    )
    # The opaque, HMAC-signed token. NOT an image, NOT a score — just the signature envelope.
    token: Mapped[str] = mapped_column(Text, nullable=False)
    # Soft kill-switch: a revoked card returns 410 on read (the token still verifies, but we
    # refuse to serve it). Additive default False.
    revoked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    user: Mapped["User"] = relationship(back_populates="share_cards")
