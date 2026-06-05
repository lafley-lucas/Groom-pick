"""Level name map (D5 — growth-journey labels, config not code-logic).

PRD §6 / constraint #4: levels are an ADDITIVE growth journey, never a military/hierarchy
rank (no "이등병/대장" ladder, no superiority framing) and never an appearance tier (#1).
The label set lives here as a plain config map so an A/B copy change is a data change, not
a logic change. `level_name(level)` maps the numeric level (from ProgressService.level_for)
to a friendly stage name, clamping above the top tier (the journey continues, it doesn't
"max out" into a rank).
"""

from __future__ import annotations

# Growth-journey stage names. Index 0 is unused (levels start at 1). Deliberately gentle,
# additive, non-hierarchical (#4) and non-appearance (#1). PLACEHOLDER copy (final wording
# is a separate task) but the TONE here is load-bearing.
_LEVEL_NAMES = [
    "",              # level 0 (never used; levels start at 1)
    "관리 새싹",        # 1
    "관리 입문",        # 2
    "관리 적응 중",      # 3
    "관리 루틴러",       # 4
    "관리 습관러",       # 5
    "스스로 관리러",      # 6
]

_TOP_NAME = "스스로 관리러"  # the journey continues; we don't invent a "rank" above this.


def level_name(level: int) -> str:
    """Map a numeric level (>=1) to its growth-journey stage name. Clamps high levels to the
    top stage name (no overflow into an invented higher rank). Level <1 is treated as 1."""
    if level < 1:
        level = 1
    if level < len(_LEVEL_NAMES):
        return _LEVEL_NAMES[level]
    return _TOP_NAME
