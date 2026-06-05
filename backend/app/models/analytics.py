"""AnalyticsEvent (STAGE 2 step ⑨, PRD §10 step 9 / §11 gate ④) — retention/fun/edu log.

ONE append-only event row per user action we want to cohort on: D7/D14 retention,
felt_score_ok/felt_obs_ok (C1, kept as two separate flags), 재미 NPS (M1), 교육 효과
(M2 — guide-viewed vs quest-completed for gate ④), 가이드 열람·완료율.

D7/D14 are NOT a stored field: they are query-time cohorts derived from `created_at`
(TimestampMixin) joined against users/scans. There is no retention column or endpoint.

Hard constraints reflected structurally (this is the single most A5-sensitive table — it
exists to be exported to an analyst, so it must be impossible to leak content through it):
  * #9 / A5 — there is NO column for image bytes/base64, NO column for the engine's
    observation TEXT, NO raw IP, and NO score column. `meta` is a tiny opaque JSON for
    SAFE flags only (booleans / small ints / enums, e.g. {"felt_obs_ok": true} or
    {"rating": 4}). The analytics service is the gatekeeper that only ever writes those.
  * #6  — every event references ONLY the acting user (user_id). No column points at
    another user; no cross-user / leaderboard surface can be built from this table.
  * #1/#3/#8 — no appearance/looks/bone-structure/diagnosis text; only enums + ids + flags.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Optional

from sqlalchemy import JSON, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.user import User


class AnalyticsEvent(PkMixin, TimestampMixin, Base):
    """One logged user action. `event_type` is a closed-set code (validated by the
    analytics service against EVENT_TYPES); the optional `scan_id`/`quest_id`/`axis`
    are opaque references/enums; `meta` is a tiny JSON of safe flags only (A5)."""

    __tablename__ = "analytics_events"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)

    # Opaque references only — never the image, never observation text.
    scan_id: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    quest_id: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    axis: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)

    # Tiny JSON for SAFE flags only (bool / small int / enum). The analytics service is
    # the gate that ensures nothing image/obs/PII-shaped ever lands here (A5).
    meta: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)

    user: Mapped["User"] = relationship()
