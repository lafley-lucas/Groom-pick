"""Concern -> first-quest axis routing (F4.2/F4.5, STAGE 2 §6.2/§9-A).

The questionnaire's Q1 concern names a *starting axis* for the user's first quest. F4.2
moved §6.2 "eyebrow forced" from a blanket rule down to a DEFAULT: a user who NAMED a
concern gets that axis; only "unsure" / selfie-only users fall back to the eyebrow
instant win.

Everything here is a flat JSON lookup + a hard validated-axis allow-list. Deterministic,
O(1), NO LLM (B2). The JSON is advisory; this module is the FINAL gate that guarantees a
LOCKED / un-validated axis (sideburn/shave/nose_hair) is NEVER returned as a quest axis
(gate ① / M5) — the same guard infer_axis() applies, replicated here so neither path can
leak an un-validated axis even if the JSON is edited.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Optional

# data/concern_to_axis_v0.json relative to backend/ (this file is app/services/).
_RULES_PATH = Path(__file__).resolve().parents[2] / "data" / "concern_to_axis_v0.json"

# v0 validated axes only — the SAME allow-list intake.infer_axis() enforces. NOTHING here
# may return an axis outside this set, regardless of what the JSON says (gate ①).
_VALIDATED_AXES = ("skin", "eyebrow")

# Final fallback when a concern routes to a LOCKED / unknown axis with no usable fallback.
_FALLBACK_AXIS = "eyebrow"

# Sentinel the JSON uses for an axis that exists in the product but is not yet validated.
_LOCKED = "LOCKED"


@lru_cache(maxsize=1)
def load_rules(path: str | None = None) -> dict[str, Any]:
    p = Path(path) if path else _RULES_PATH
    with p.open(encoding="utf-8") as fh:
        return json.load(fh)


def _gate(axis: str | None) -> str:
    """Clamp any axis to the validated allow-list (gate ①). Anything LOCKED / un-validated
    / unknown collapses to the eyebrow safety net rather than leaking to the UI."""
    return axis if axis in _VALIDATED_AXES else _FALLBACK_AXIS


def route_concern(
    q1_concern: str | None,
    *,
    rules: dict[str, Any] | None = None,
) -> str:
    """Map a Q1 concern token to a v0 *validated* first-quest axis.

    skin/eyebrow -> that axis. sideburn_shave -> its JSON `fallback` (skin), because the
    shave axis is LOCKED in v0. unsure / unknown / None -> eyebrow (the §9-A safety net).
    Guaranteed to return one of _VALIDATED_AXES (the final gate clamps it), so the first
    quest is never built on an un-validated axis.
    """
    table = rules or load_rules()
    entry = table.get("concerns", {}).get(q1_concern or "")
    if entry is None:
        return _FALLBACK_AXIS

    axis = entry.get("axis")
    if axis == _LOCKED:
        # Locked concern: prefer the JSON-declared fallback, then clamp it anyway.
        return _gate(entry.get("fallback"))
    return _gate(axis)


def offers_eyebrow_quick_win(
    q1_concern: str | None,
    *,
    rules: dict[str, Any] | None = None,
) -> bool:
    """True when the routed axis is the slow tracking axis (skin) and the concern carries an
    `offer_quick_win: eyebrow` flag — the UI then shows the "눈썹 5분 빠른 승리" 보조 카드
    alongside the (slow) skin first quest (F4.2). Advisory UI hint only; not a second quest.
    """
    table = rules or load_rules()
    entry = table.get("concerns", {}).get(q1_concern or "")
    if entry is None:
        return False
    return entry.get("offer_quick_win") == "eyebrow"


def locked_card_for(
    q1_concern: str | None,
    *,
    rules: dict[str, Any] | None = None,
) -> Optional[str]:
    """The locked-axis card code (e.g. 'shave') to surface for a LOCKED concern, or None.

    Drives F4-c's LockedAxisCard ("6/11 출시 예정 + 알림 받기"). Returns None for concerns
    that map to an active validated axis (no locked card to show)."""
    table = rules or load_rules()
    entry = table.get("concerns", {}).get(q1_concern or "")
    if entry is None or entry.get("axis") != _LOCKED:
        return None
    return entry.get("locked_card")
