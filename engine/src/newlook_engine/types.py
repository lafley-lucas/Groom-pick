"""ScanResult schema — engine ↔ caller contract.

Spec ref: newlook_engine_v2_spec.md §2 (output schema).
Pydantic is the Python equivalent of zod referenced in the spec.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

MediaType = Literal["image/jpeg", "image/png", "image/webp"]


class AxisResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    score: int = Field(ge=0, le=100)
    observations: str
    quest: str


class ScanResult(BaseModel):
    """Engine output. Every field is required so callers never have to None-check."""

    model_config = ConfigDict(extra="forbid")

    is_face_visible: bool
    lighting_note: str = ""
    partial_occlusion: str = ""
    eyebrow: AxisResult
    skin: AxisResult
    overall_note: str = ""

    @property
    def overall_score(self) -> int:
        """(eyebrow + skin) / 2 — spec §3. Service uses this for the headline number."""
        return round((self.eyebrow.score + self.skin.score) / 2)


def band_for_score(score: int) -> Literal["start", "ongoing", "well_groomed"]:
    """Spec §3 score bands.

    0–54  → 관리 시작 단계 (warning tone)
    55–74 → 관리 중 (amber)
    75+   → 잘 관리됨 (success-teal)
    """
    if score <= 54:
        return "start"
    if score <= 74:
        return "ongoing"
    return "well_groomed"
