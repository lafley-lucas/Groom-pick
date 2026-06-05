"""Pure unit tests for `decide_branch` — the §9.1 result-screen decision table.

These are DB- and network-free: we build engine `ScanResult` objects by hand and a
bare `Scan` instance (no session) for the previous-scan context. The whole point is to
pin down the PRIORITY ORDER (first match wins) across all five branches, since the live
endpoint only ever exercises one branch per request.

Constraint check baked into the assertions:
  * S-Reject must surface NO score (#1/#10): empty axis views + suppress_score True.
  * The low-confidence branch (D2/#3 proxy) must WIN over first/rescan when a candor
    flag is present — that ordering is the bug-prone part.
"""

from __future__ import annotations

from app.models.scan import Scan
from app.services.scan_branch import (
    BRANCH_FIRST,
    BRANCH_LOW_CONF,
    BRANCH_REJECT,
    BRANCH_RESCAN_HOLD,
    BRANCH_RESCAN_VALID,
    decide_branch,
)
from newlook_engine import ScanResult
from newlook_engine.types import AxisResult


def _result(
    *,
    is_face_visible: bool = True,
    eyebrow_score: int = 60,
    skin_score: int = 55,
    lighting_note: str = "",
    partial_occlusion: str = "",
) -> ScanResult:
    """Build a schema-valid ScanResult directly (no engine call)."""
    return ScanResult(
        is_face_visible=is_face_visible,
        eyebrow=AxisResult(
            score=eyebrow_score,
            observations="Brows tidy.",
            quest="Brush brows up.",
        ),
        skin=AxisResult(
            score=skin_score,
            observations="Skin hydrated.",
            quest="Add SPF moisturizer.",
        ),
        overall_note="Good base.",
        lighting_note=lighting_note,
        partial_occlusion=partial_occlusion,
    )


def _prev_scan(*, lighting_note: str = "", partial_occlusion: str = "") -> Scan:
    """Bare Scan instance (NOT persisted) — only the lighting fields matter for D2."""
    return Scan(lighting_note=lighting_note, partial_occlusion=partial_occlusion)


# --- row 1: face not visible -> S-Reject ------------------------------------------


def test_face_not_visible_is_reject_with_no_score() -> None:
    decision = decide_branch(
        _result(is_face_visible=False), is_first_scan=True, prev_scan=None
    )
    assert decision.branch == BRANCH_REJECT
    assert decision.suppress_score is True
    # #1/#10: a reject surfaces NO band labels and NO axis views (no score path).
    assert decision.axes == []
    assert decision.overall_score is None
    assert decision.overall_band_label_key is None


# --- row 2: candor flag (lighting/occlusion) -> S-LowConf (wins over first) ---------


def test_lighting_note_triggers_low_conf_even_on_first_scan() -> None:
    # Priority check: is_first_scan=True would otherwise be S-First, but a candor flag
    # MUST take precedence (row 2 above row 3).
    decision = decide_branch(
        _result(lighting_note="backlit, face in shadow"),
        is_first_scan=True,
        prev_scan=None,
    )
    assert decision.branch == BRANCH_LOW_CONF
    assert decision.suppress_score is True


def test_partial_occlusion_triggers_low_conf_even_on_first_scan() -> None:
    decision = decide_branch(
        _result(partial_occlusion="hair covering left brow"),
        is_first_scan=True,
        prev_scan=None,
    )
    assert decision.branch == BRANCH_LOW_CONF


# --- row 3: clean first scan -> S-First --------------------------------------------


def test_clean_first_scan_is_first() -> None:
    decision = decide_branch(_result(), is_first_scan=True, prev_scan=None)
    assert decision.branch == BRANCH_FIRST
    assert decision.suppress_score is True
    # First scan carries axes + score in the payload (just not as a headline).
    assert {a.axis for a in decision.axes} == {"eyebrow", "skin"}
    assert decision.overall_score == _result().overall_score


# --- row 4: rescan, same (clean) lighting -> S-Rescan-Valid ------------------------


def test_rescan_same_clean_lighting_is_valid() -> None:
    decision = decide_branch(
        _result(),
        is_first_scan=False,
        prev_scan=_prev_scan(),
    )
    assert decision.branch == BRANCH_RESCAN_VALID
    # comparison is valid: both this + prev are clean (D2 predicate).
    assert {a.axis for a in decision.axes} == {"eyebrow", "skin"}


# --- row 5: rescan, mismatched lighting -> S-Rescan-Hold ---------------------------


def test_rescan_prev_dirty_lighting_is_hold() -> None:
    # prev scan had a candor flag -> comparison NOT valid -> Hold.
    decision = decide_branch(
        _result(),
        is_first_scan=False,
        prev_scan=_prev_scan(lighting_note="prev was backlit"),
    )
    assert decision.branch == BRANCH_RESCAN_HOLD


def test_rescan_no_prev_scan_is_hold() -> None:
    # is_first_scan=False but prev_scan missing -> cannot validate comparison -> Hold.
    decision = decide_branch(_result(), is_first_scan=False, prev_scan=None)
    assert decision.branch == BRANCH_RESCAN_HOLD


# --- priority ordering (explicit) --------------------------------------------------


def test_reject_beats_candor_and_first() -> None:
    # face-not-visible + a candor flag + first scan: Reject must still win (row 1 top).
    decision = decide_branch(
        _result(is_face_visible=False, lighting_note="backlit"),
        is_first_scan=True,
        prev_scan=None,
    )
    assert decision.branch == BRANCH_REJECT
    assert decision.axes == []


def test_candor_beats_rescan() -> None:
    # rescan with a candor flag this time: LowConf (row 2) wins over rescan rows (4/5),
    # even though prev was clean.
    decision = decide_branch(
        _result(lighting_note="this one is backlit"),
        is_first_scan=False,
        prev_scan=_prev_scan(),
    )
    assert decision.branch == BRANCH_LOW_CONF
