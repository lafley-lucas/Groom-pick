"""Persist an engine ScanResult into a Scan row (derived data only).

CONSTRAINT #9 / A5 — the selfie itself is NEVER written. This module maps the engine's
*derived* output (scores, observation/quest text, lighting/occlusion notes) plus the
AnalyzeOutcome's `prompt_version` (A3) onto the Scan columns, and explicitly leaves the
image-bearing / not-yet-in-engine columns NULL:

  * `image_ref`            -> NULL  (no image reference is stored; process-and-discard)
  * `*_confidence`         -> NULL  (the engine has no confidence field)
  * `*_signals`            -> NULL  (structured signals are a v2.1 engine backlog item)

A face-not-visible result (S-Reject) is a NORMAL outcome, so we still persist a minimal
row for B4 / ⑨ logging: is_face_visible=False, null per-axis scores, prompt_version kept.
"""

from __future__ import annotations

from app.models.scan import Scan
from newlook_engine import ScanResult


def persist_scan(
    session,
    *,
    user_id: str,
    result: ScanResult,
    prompt_version: str,
) -> Scan:
    """Create + flush a Scan row from derived engine data. Does NOT commit.

    The caller owns the transaction boundary (the scan route commits once, together with
    the ProgressService update, so the Scan and the mirrored score never drift — C3).
    """
    face = result.is_face_visible

    scan = Scan(
        user_id=user_id,
        # A5/#9: never an image payload. Stays NULL.
        image_ref=None,
        is_face_visible=face,
        lighting_note=result.lighting_note or "",
        partial_occlusion=result.partial_occlusion or "",
        prompt_version=prompt_version,  # A3
        overall_note=result.overall_note or "",
        # Engine has no confidence/signals — keep NULL (do not fabricate).
        eyebrow_confidence=None,
        eyebrow_signals=None,
        skin_confidence=None,
        skin_signals=None,
    )

    if face:
        scan.eyebrow_score = result.eyebrow.score
        scan.eyebrow_obs = result.eyebrow.observations
        scan.eyebrow_quest = result.eyebrow.quest
        scan.skin_score = result.skin.score
        scan.skin_obs = result.skin.observations
        scan.skin_quest = result.skin.quest
    else:
        # S-Reject: minimal row, no scores (nothing was read).
        scan.eyebrow_score = None
        scan.eyebrow_obs = None
        scan.eyebrow_quest = None
        scan.skin_score = None
        scan.skin_obs = None
        scan.skin_quest = None

    session.add(scan)
    session.flush()  # assign PK; caller commits.
    return scan
