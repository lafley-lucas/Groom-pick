"""before/after delta builder for the rescan loop (STAGE 2 step ⑥, C2).

`build_before_after(prev_scan, new_scan)` produces the per-axis change between a previous
scan and a new one, for the S-Rescan-Valid screen. The ONLY thing it surfaces is the
groomed-state BAND-LABEL transition (e.g. start -> ongoing) plus a coarse direction; it
never emits raw appearance description (#1/#3) and never blames (#4 — a non-positive delta
is framed neutrally as "유지/보류", never "나빠졌다").

C2 (real-improvement honesty): a change is only counted as a TRUE improvement when BOTH
scans were shot in comparable ("clean") conditions, i.e. both have blank lighting_note AND
blank partial_occlusion (the D2 interim predicate, identical to scan_branch._lighting_
consistent). If either scan is not clean, `comparable=False` and `improvement=False` for
every axis: we still show the band labels so the user sees their current stage, but we do
NOT claim a before/after improvement off non-comparable lighting (no fake delta).

#9/A5: works purely on already-derived Scan columns (scores, band labels, lighting notes).
No image is touched. The numeric scores are carried in the dataclass for the (score-allowed)
/progress surface only; the result screen renders band-label transitions, not the numbers.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from app.models.scan import Scan
from newlook_engine.types import band_for_score

# Ordering of the additive groomed-state bands (low -> high). Used to derive a direction
# WITHOUT inventing any appearance wording.
_BAND_ORDER = {"start": 0, "ongoing": 1, "well_groomed": 2}

# The two v0 axes (D1). Kept explicit, not magic.
_AXES = ("eyebrow", "skin")

# 애프터(재촬영) 판독의 '관리 완료' 기준 — 첫 판독보다 관대하게 잡아 변화를 체감하게 한다(mj 요청).
# 일반 밴드(band_for_score, 75 컷)와 별개로, 재촬영 화면에서만 쓰는 성취 판정. 숫자는 쉽게 조절.
EYEBROW_MANAGED_MIN = 65  # 눈썹: 65점 이상이면 '관리 됨'
SKIN_MANAGED_TOLERANCE = 5  # 피부: 첫 점수 -5점 이상 유지면 '관리 됨'(소폭 하락도 유지로 인정)
SKIN_MANAGED_FALLBACK = 70  # 피부 첫 점수가 없을 때(이론상) 폴백 컷


def _managed(axis: str, before_score: Optional[int], after_score: Optional[int]) -> bool:
    """재촬영 판독에서 이 축이 '관리 완료'로 볼 만한가(관대한/상대 기준). after 점수 없으면 False."""
    if after_score is None:
        return False
    if axis == "eyebrow":
        return after_score >= EYEBROW_MANAGED_MIN
    if axis == "skin":
        base = (before_score - SKIN_MANAGED_TOLERANCE) if before_score is not None else SKIN_MANAGED_FALLBACK
        return after_score >= base
    return False


def _scan_clean(scan: Scan) -> bool:
    """C2/D2 predicate: this scan was shot under comparable ('clean') conditions."""
    return not (
        (scan.lighting_note or "").strip()
        or (scan.partial_occlusion or "").strip()
    )


def _axis_score(scan: Scan, axis: str) -> Optional[int]:
    return getattr(scan, f"{axis}_score")


@dataclass(frozen=True)
class AxisDelta:
    """One axis' before/after transition. Band labels + a coarse direction only.

    `direction` is one of "up" / "same" / "down" (down is shown neutrally as "유지/보류" by
    the UI copy, never blamed — #4). `improvement` is True ONLY when direction=="up" AND the
    comparison is comparable (C2). `score_before`/`score_after` are for /progress, not the
    rescan headline.
    """

    axis: str
    band_before: Optional[str]
    band_after: Optional[str]
    direction: str
    improvement: bool
    # 재촬영 '관리 완료' 판정(관대/상대 기준, 첫 판독보다 너그럽게 — 변화 체감용).
    managed: bool = False
    score_before: Optional[int] = None
    score_after: Optional[int] = None


@dataclass(frozen=True)
class BeforeAfter:
    """Whole-scan before/after. `comparable` (C2) gates whether ANY axis can be a true
    improvement. `any_improvement` is a convenience for the celebration trigger (always
    False when not comparable)."""

    comparable: bool
    axes: list[AxisDelta] = field(default_factory=list)

    @property
    def any_improvement(self) -> bool:
        return any(a.improvement for a in self.axes)


def _direction(before: Optional[str], after: Optional[str]) -> str:
    if before is None or after is None:
        return "same"
    b, a = _BAND_ORDER.get(before, 0), _BAND_ORDER.get(after, 0)
    if a > b:
        return "up"
    if a < b:
        return "down"
    return "same"


def build_before_after(prev_scan: Scan, new_scan: Scan) -> BeforeAfter:
    """Compute the per-axis band-label transition between two scans (C2).

    A TRUE improvement is counted only when both scans are clean (comparable lighting/
    occlusion) AND the band moved up. Otherwise the delta is shown for context but
    improvement=False (we never fabricate progress from non-comparable conditions).
    """
    comparable = _scan_clean(prev_scan) and _scan_clean(new_scan)

    axes: list[AxisDelta] = []
    for axis in _AXES:
        before_score = _axis_score(prev_scan, axis)
        after_score = _axis_score(new_scan, axis)
        band_before = band_for_score(before_score) if before_score is not None else None
        band_after = band_for_score(after_score) if after_score is not None else None
        direction = _direction(band_before, band_after)
        # C2: only a comparable, upward move is a real improvement.
        improvement = comparable and direction == "up"
        axes.append(
            AxisDelta(
                axis=axis,
                band_before=band_before,
                band_after=band_after,
                direction=direction,
                improvement=improvement,
                managed=_managed(axis, before_score, after_score),
                score_before=before_score,
                score_after=after_score,
            )
        )

    return BeforeAfter(comparable=comparable, axes=axes)
