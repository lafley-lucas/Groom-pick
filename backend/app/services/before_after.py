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
                score_before=before_score,
                score_after=after_score,
            )
        )

    return BeforeAfter(comparable=comparable, axes=axes)
