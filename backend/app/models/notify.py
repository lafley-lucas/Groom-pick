"""AxisNotifyRequest (F4.4) — "출시되면 알림 받기" demand signal for a LOCKED axis.

When a user taps a LockedAxisCard (면도/구레나룻, not yet validated in v0), we log ONE row
here. The COUNT of these rows is the real-demand signal that decides whether the locked
axis is worth building (F4 risk table: "잠금 카드 탭률" quantified). No score, no analysis —
a locked axis has none (gate ①).

Hard constraints reflected structurally:
  * #9 / A5 — NO image, NO observation text, NO raw IP, NO score column. Only the
    anonymous device_id, an axis enum, and a timestamp.
  * Demand is counted PER (device, axis): a duplicate tap from the same device is idempotent
    (a unique constraint), so one enthusiastic user can't inflate the demand signal.
"""

from __future__ import annotations

from sqlalchemy import String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

# The only axes that may be requested — the LOCKED, not-yet-validated axes (gate ①). A
# request for a validated axis (skin/eyebrow) is meaningless (it already exists) and is
# rejected at the endpoint, not stored here.
NOTIFIABLE_AXES = ("shave", "sideburn")


class AxisNotifyRequest(PkMixin, TimestampMixin, Base):
    __tablename__ = "axis_notify_requests"
    __table_args__ = (
        # Idempotent demand: one row per (device, axis). A re-tap is a no-op success.
        UniqueConstraint("device_id", "axis", name="uq_axis_notify_device_axis"),
    )

    # Anonymous device identity (mirrors users.device_id). We store it directly (not a FK to
    # users.id) so an early tap before any User row still counts as demand. Opaque, never logged.
    device_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)

    # The LOCKED axis the user wants notified about (NOTIFIABLE_AXES enum, validated at the
    # endpoint). Never a score-bearing surface.
    axis: Mapped[str] = mapped_column(String(32), nullable=False)
