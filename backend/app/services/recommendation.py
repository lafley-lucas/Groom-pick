"""Recommendation matching — deterministic, O(1), NO second LLM call (B2 / decision #3).

PRD §7.1: signal -> category, externalized to a JSON rule table (no code if-else for the
mapping). This service is the hybrid resolver:

  1. base mapping: (axis, band) -> ordered list of starter categories. Always present.
  2. keyword boost: scan observation text contains a known keyword -> promote that
     category to the FRONT of the list (signals-lite, since the engine has no signals
     field yet — decision #3 graceful fallback).

When no keywords match, only the base mapping is used (graceful fallback). The result is
a deterministic, ordered list of category strings; product selection/ranking against the
catalog happens in the (later) ranking step. Everything here is pure + offline.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

# data/recommendation_rules.json relative to backend/ (this file is app/services/).
_RULES_PATH = Path(__file__).resolve().parents[2] / "data" / "recommendation_rules.json"


@lru_cache(maxsize=1)
def load_rules(path: str | None = None) -> dict[str, Any]:
    p = Path(path) if path else _RULES_PATH
    with p.open(encoding="utf-8") as fh:
        return json.load(fh)


def categories_for(
    axis_code: str,
    band: str,
    *,
    observations: str = "",
    rules: dict[str, Any] | None = None,
) -> list[str]:
    """Return ordered starter categories for (axis, band), boosted by observation keywords.

    Deterministic and O(1) in the number of rules (small, fixed table). Returns [] for an
    unknown axis (caller decides fallback) so the call never raises on new/unseeded axes.
    """
    table = rules or load_rules()
    axis_rules = table.get("axes", {}).get(axis_code)
    if axis_rules is None:
        return []

    base: list[str] = list(axis_rules.get("base", {}).get(band, []))

    # Keyword boost: promote matched categories to the front, preserving rule order and
    # de-duplicating. Case-insensitive substring match (Korean + English handled).
    obs = observations.lower()
    boosted: list[str] = []
    for rule in axis_rules.get("keyword_boosts", []):
        if any(token.lower() in obs for token in rule.get("match", [])):
            cat = rule["category"]
            if cat not in boosted:
                boosted.append(cat)

    ordered: list[str] = []
    for cat in boosted + base:
        if cat not in ordered:
            ordered.append(cat)
    return ordered
