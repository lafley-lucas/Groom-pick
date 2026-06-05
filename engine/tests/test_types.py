import pytest
from pydantic import ValidationError

from newlook_engine.types import AxisResult, ScanResult, band_for_score


def _valid_payload(**overrides):
    base = {
        "is_face_visible": True,
        "lighting_note": "",
        "partial_occlusion": "",
        "eyebrow": {"score": 60, "observations": "ok", "quest": "trim"},
        "skin": {"score": 70, "observations": "ok", "quest": "wash"},
        "overall_note": "",
    }
    base.update(overrides)
    return base


def test_valid_scan_result():
    result = ScanResult.model_validate(_valid_payload())
    assert result.overall_score == 65
    assert result.eyebrow.score == 60


def test_overall_score_rounds_half_up_correctly():
    # (60 + 71) / 2 = 65.5 → round() banker's rounding gives 66 in py3
    payload = _valid_payload(skin={"score": 71, "observations": "x", "quest": "y"})
    assert ScanResult.model_validate(payload).overall_score == 66


def test_score_out_of_range_rejected():
    with pytest.raises(ValidationError):
        AxisResult.model_validate({"score": 101, "observations": "x", "quest": "y"})
    with pytest.raises(ValidationError):
        AxisResult.model_validate({"score": -1, "observations": "x", "quest": "y"})


def test_unknown_fields_rejected():
    payload = _valid_payload()
    payload["sneaky"] = "shouldn't be here"
    with pytest.raises(ValidationError):
        ScanResult.model_validate(payload)


def test_band_thresholds():
    assert band_for_score(0) == "start"
    assert band_for_score(54) == "start"
    assert band_for_score(55) == "ongoing"
    assert band_for_score(74) == "ongoing"
    assert band_for_score(75) == "well_groomed"
    assert band_for_score(100) == "well_groomed"
