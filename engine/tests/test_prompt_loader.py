from pathlib import Path

import pytest
import yaml

from newlook_engine.prompt_loader import load_rubric


def test_default_rubric_loads():
    rubric = load_rubric()
    assert rubric.version.startswith("v2")
    # Prompt body must contain the v2-specific patch markers from spec §4.
    assert "P1" in rubric.prompt
    assert "P2" in rubric.prompt
    assert "P3" in rubric.prompt
    assert "is_face_visible" in rubric.prompt


def test_load_rubric_rejects_empty_version(tmp_path: Path):
    bad = tmp_path / "bad.yaml"
    bad.write_text(yaml.safe_dump({"prompt_version": "", "prompt": "x"}), encoding="utf-8")
    with pytest.raises(ValueError):
        load_rubric(bad)


def test_load_rubric_rejects_empty_prompt(tmp_path: Path):
    bad = tmp_path / "bad.yaml"
    bad.write_text(yaml.safe_dump({"prompt_version": "v1", "prompt": "   "}), encoding="utf-8")
    with pytest.raises(ValueError):
        load_rubric(bad)
