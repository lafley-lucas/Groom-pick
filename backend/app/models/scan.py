"""Scan (§8) — one persisted analysis result.

Stores ONLY derived data from the engine's ScanResult plus the prompt_version from the
AnalyzeOutcome (A3). The actual engine contract has NO confidence / signals fields
(newlook_engine.types.ScanResult = is_face_visible, lighting_note, partial_occlusion,
eyebrow/skin AxisResult{score,observations,quest}, overall_note). So:

  * eyebrow_confidence / skin_confidence / *_signals are NULLABLE here. We fill signals
    with keyword/derived values when available and leave confidence null; the low-conf
    UI branch (§9 row 2) is driven by lighting_note / partial_occlusion being non-empty
    rather than a confidence number (decision #3).

CONSTRAINT #9 / A5 — there is NO column that stores image bytes or base64. `image_ref`
is a NON-PERSISTENT reference slot (nullable, expected null); the selfie is
process-and-discard and is never written to this table.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Optional

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.quest import Quest
    from app.models.user import User


class Scan(PkMixin, TimestampMixin, Base):
    __tablename__ = "scans"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Non-persistent reference ONLY. Never the image payload (A5). Expected null in v0.
    image_ref: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)

    is_face_visible: Mapped[bool] = mapped_column(Boolean, nullable=False)
    # Non-empty => "candor badge" + retake hook (§9 row 2). Replaces confidence branch.
    lighting_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    partial_occlusion: Mapped[str] = mapped_column(Text, nullable=False, default="")

    prompt_version: Mapped[str] = mapped_column(String(32), nullable=False)  # A3

    # --- eyebrow axis ---
    eyebrow_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    eyebrow_confidence: Mapped[Optional[float]] = mapped_column(nullable=True)  # not in engine yet
    eyebrow_signals: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)
    eyebrow_obs: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    eyebrow_quest: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # --- skin axis ---
    skin_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    skin_confidence: Mapped[Optional[float]] = mapped_column(nullable=True)
    skin_signals: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)
    skin_obs: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    skin_quest: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    overall_note: Mapped[str] = mapped_column(Text, nullable=False, default="")

    # C1: kept as TWO separate nullable booleans, never collapsed into one.
    felt_score_ok: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    felt_obs_ok: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)

    # v2.1 §5.5: 트러블 자가보고(none|mild|severe) — 요청에서 옴(엔진 미전달). 관측성·재질문 방지.
    trouble_self_report: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)

    user: Mapped["User"] = relationship(back_populates="scans")
    quests: Mapped[list["Quest"]] = relationship(back_populates="scan")

    @property
    def has_candor_flag(self) -> bool:
        """§9 row 2 trigger: low-confidence stand-in (no confidence field in engine)."""
        return bool(self.lighting_note.strip() or self.partial_occlusion.strip())
