"""Load RUBRIC_PROMPT_V2 from external YAML (spec A3).

Prompt is NOT inlined in source so it can be swapped for A/B tests or hot-fixed
without a code deploy. Every scan logs prompt_version so score-distribution shifts
can be attributed to a specific prompt revision.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

import yaml

_DEFAULT_CONFIG_PATH = Path(__file__).resolve().parents[2] / "config" / "rubric.yaml"


@dataclass(frozen=True)
class RubricPrompt:
    version: str
    prompt: str


def load_rubric(path: Path | str | None = None) -> RubricPrompt:
    config_path = Path(path) if path else Path(os.environ.get("RUBRIC_PATH", _DEFAULT_CONFIG_PATH))
    with config_path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    version = data["prompt_version"]
    prompt = data["prompt"]
    if not isinstance(version, str) or not version:
        raise ValueError("prompt_version must be a non-empty string")
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("prompt must be a non-empty string")
    return RubricPrompt(version=version, prompt=prompt)
