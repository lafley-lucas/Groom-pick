"""Result-screen branch decision (§9.1 결정 테이블).

`decide_branch()` maps an engine ScanResult (+ first-scan / previous-scan context) to
exactly ONE result screen, using the §9.1 priority order (top to bottom, FIRST MATCH
STOPS). This is the single authority the frontend obeys — the client never re-derives the
branch, it just renders the component named by `BranchDecision.branch`.

Hard constraints enforced here:
  * #1 / #3 — NO appearance / attractiveness / bone-structure text. We surface only the
    groomed-state BAND LABEL KEY (start / ongoing / well_groomed) + the engine's additive
    observation/quest text. We never emit a verdict like "good-looking" or a face-shape note.
  * #4 — additive, non-blaming. The 0-54 band is a "start" stage, not a failing grade; the
    frontend reframes it ("성장 잠재력 최대"), and nothing here phrases it as a deficiency.
  * #8 — no "diagnosis" wording; this is a groomed-state reading.
  * M5 / §6.3 — the absolute overall score is carried in the payload (the /progress tab is
    the only place it is shown large) but `decide_branch` deliberately does NOT make it the
    headline; for S-First it sets `suppress_score=True` so the UI cannot render a big number.

Note on the engine contract: ScanResult has NO confidence field. The "low confidence"
branch (row 2) is driven by `has_candor_flag` — lighting_note OR partial_occlusion being
non-empty (project decision #3 / D2). "Same lighting" for the rescan-valid branch (row 4)
is the D2 interim predicate: BOTH scans have lighting_note AND partial_occlusion blank.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from app.models.scan import Scan
from newlook_engine import ScanResult
from newlook_engine.types import band_for_score

# Branch identifiers — the frontend switches its result component on these exact strings.
BRANCH_REJECT = "S-Reject"
BRANCH_LOW_CONF = "S-LowConf"
BRANCH_FIRST = "S-First"
BRANCH_RESCAN_VALID = "S-Rescan-Valid"
BRANCH_RESCAN_HOLD = "S-Rescan-Hold"


def _band(score: int) -> str:
    """Band label KEY only (start / ongoing / well_groomed). Never a grade word.

    band_for_score is a module-level function in newlook_engine.types (NOT a ScanResult
    method); we re-export it through the gateway boundary intentionally thinly.
    """
    return band_for_score(score)


@dataclass(frozen=True)
class AxisView:
    """Per-axis display payload — groomed-state band + the engine's additive text only.

    No raw appearance/looks language is added here; `band_label_key` is one of the three
    additive stage keys and `observations`/`quest` come verbatim from the engine's
    constructive rubric output.
    """

    axis: str
    score: int
    band_label_key: str
    observations: str
    quest: str


@dataclass(frozen=True)
class BranchDecision:
    """The single source of truth for which result screen renders and what it shows.

    `overall_score` / `overall_band_label_key` are included so the (score-allowed)
    /progress surface can use them, but `suppress_score=True` tells the result screen it
    must NOT render the absolute number as a headline (M5). For S-Reject / un-scored
    branches the axis views and scores are absent.
    """

    branch: str
    suppress_score: bool = True
    overall_score: Optional[int] = None
    overall_band_label_key: Optional[str] = None
    overall_note: str = ""
    axes: list[AxisView] = field(default_factory=list)


def _axis_views(result: ScanResult) -> list[AxisView]:
    return [
        AxisView(
            axis="eyebrow",
            score=result.eyebrow.score,
            band_label_key=_band(result.eyebrow.score),
            observations=result.eyebrow.observations,
            quest=result.eyebrow.quest,
        ),
        AxisView(
            axis="skin",
            score=result.skin.score,
            band_label_key=_band(result.skin.score),
            observations=result.skin.observations,
            quest=result.skin.quest,
        ),
    ]


def _lighting_consistent(scan_like) -> bool:
    """D2 predicate: this scan was shot in 'clean' conditions (both notes blank)."""
    return not (
        (scan_like.lighting_note or "").strip()
        or (scan_like.partial_occlusion or "").strip()
    )


def decide_branch(
    result: ScanResult,
    *,
    is_first_scan: bool,
    prev_scan: Optional[Scan] = None,
) -> BranchDecision:
    """Pick the result screen per §9.1 (priority order, first match wins).

    1. is_face_visible=false                              -> S-Reject (no score shown)
    2. has_candor_flag (lighting/occlusion non-empty)     -> S-LowConf (candor badge)
    3. first scan for this user                           -> S-First
    4. rescan & same lighting as prev (D2: both clean)    -> S-Rescan-Valid
    5. rescan & different lighting                        -> S-Rescan-Hold
    """
    # 1) Face not visible — a NORMAL engine outcome, not an error. No score, ever (#10
    #    retake prompt is rendered by the Reject screen).
    if not result.is_face_visible:
        return BranchDecision(branch=BRANCH_REJECT, suppress_score=True)

    overall = result.overall_score
    common = dict(
        overall_score=overall,
        overall_band_label_key=_band(overall),
        overall_note=result.overall_note,
        axes=_axis_views(result),
    )

    # 2) Low-confidence stand-in (no confidence field in the engine — D2/#3 proxy).
    if (result.lighting_note or "").strip() or (result.partial_occlusion or "").strip():
        return BranchDecision(branch=BRANCH_LOW_CONF, suppress_score=True, **common)

    # 3) First scan — "여기서 시작". Big absolute score is forbidden (M5/§6.3).
    if is_first_scan:
        return BranchDecision(branch=BRANCH_FIRST, suppress_score=True, **common)

    # 4/5) Rescan. Compare lighting consistency with the previous scan (D2): both this
    #      result AND the previous scan must be 'clean' to count as a valid comparison.
    this_clean = _lighting_consistent(result)
    prev_clean = prev_scan is not None and _lighting_consistent(prev_scan)
    if this_clean and prev_clean:
        return BranchDecision(branch=BRANCH_RESCAN_VALID, suppress_score=True, **common)

    return BranchDecision(branch=BRANCH_RESCAN_HOLD, suppress_score=True, **common)
