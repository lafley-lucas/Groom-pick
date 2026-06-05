"""Intake axis inference — pure, deterministic, NO LLM call (B2 / decision §9-A).

The 3-question intake (§9-A.1 step 2-B) is the "bridge to the selfie", not a scored
destination. It only *infers a starting axis* from Q1 so the user lands on a first quest
with zero decision burden. The questionnaire answers are NEVER sent to a vision/LLM model
— this is a flat, O(1) dict lookup.

v0 returns only validated axes (skin, eyebrow). The two answers that map to an
un-validated axis (sideburn/shave, and "don't know") both route to **eyebrow**, the
fastest instant-win axis and the §9-A safety net — there is no dead end.

Constraint #3: Q1 is about *grooming concern* ("what bothers you"), never innate bone
structure. The choice copy lives in the frontend (src/copy.ts); the enum tokens here are
the stable machine values.
"""

from __future__ import annotations

# Q1 answer whitelist (machine tokens). Frontend copy maps these to display labels.
Q1_CONCERNS = ("skin", "eyebrow", "sideburn_shave", "unsure")
Q2_ROUTINES = ("none", "basic", "some")
Q3_TIMES = ("1_2min", "5min", "10min_plus")

# v0 validated axes only. NOTHING here may return an is_validated=false axis to the UI.
_VALIDATED_AXES = ("skin", "eyebrow")

# Deterministic Q1 -> axis rule. sideburn_shave + unsure -> eyebrow (safety net; the
# real sideburn/shave axis is not validated in v0, so we never surface it as a result).
_AXIS_RULE: dict[str, str] = {
    "skin": "skin",
    "eyebrow": "eyebrow",
    "sideburn_shave": "eyebrow",
    "unsure": "eyebrow",
}

# Bridge-copy key the frontend uses to pick the right "now let's do a selfie" framing.
# "unsure"/"sideburn_shave" land on the eyebrow safety-net message.
_FALLBACK_AXIS = "eyebrow"


def infer_axis(q1_concern: str | None) -> str:
    """Map the Q1 concern token to a v0 *validated* starting axis.

    Unknown / None / un-validated -> eyebrow (the §9-A safety net). Guaranteed to return
    one of _VALIDATED_AXES, so the result screen never shows an un-validated axis.
    """
    axis = _AXIS_RULE.get(q1_concern or "", _FALLBACK_AXIS)
    # Defensive: even if the rule table is edited to point at an un-validated axis,
    # fall back rather than leak it (gate ①).
    return axis if axis in _VALIDATED_AXES else _FALLBACK_AXIS


def used_safety_net(q1_concern: str | None) -> bool:
    """True when Q1 did not directly name a validated axis (drives the eyebrow safety-net
    copy on the frontend). 'skin'/'eyebrow' = False; everything else = True."""
    return q1_concern not in ("skin", "eyebrow")
