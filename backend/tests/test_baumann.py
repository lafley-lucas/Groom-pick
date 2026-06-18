"""바우만 빠른 진단 채점 — 순수·결정론. ZERO network / ZERO LLM.

판정은 서버 권위(핸드오프 §3 의사코드 1:1). 임계값은 전부 설계값(데이터 모이면 보정).
닫힌 집합 밖 코드는 ValueError — 자유 텍스트가 채점에 흘러들지 않게.
"""

import pytest

from app.services.baumann import score_baumann, BaumannProfile


def _answers(**over):
    """대표 기본답(중성·저민감·저색소·저노화) + 덮어쓰기."""
    base = {
        "q1": "neutral", "q2": "no", "q3": "none", "q4": "none", "q5": "none",
        "q6": "none", "q7": "short", "q8": "indoor", "q9": "u20",
        "q10": "none", "q11": "wet", "q12": "any",
    }
    base.update(over)
    return base


def test_returns_profile_dataclass():
    p = score_baumann(_answers())
    assert isinstance(p, BaumannProfile)


def test_oily_sensitive_pigment_wrinkle_type():
    """전체 번들 + 고민감(합≥4) + 고색소 + 노화 → O S P W."""
    p = score_baumann(_answers(
        q1="whole_oily", q3="often", q4="often", q7="long", q8="yes", q9="50p",
    ))
    assert p.baumann_type == "OSPW"


def test_dry_resistant_nonpigment_tight_type():
    """전체 건조 + 저민감 + 저색소 + 저노화 → D R N T."""
    p = score_baumann(_answers(q1="dry"))
    assert p.baumann_type == "DRNT"


def test_tzone_sets_combination_flag_and_oily():
    p = score_baumann(_answers(q1="tzone_only"))
    assert p.flags["combination"] is True
    assert p.baumann_type[0] == "O"


def test_dehydration_flag_from_q2():
    assert score_baumann(_answers(q2="yes")).flags["dehydration"] is True
    assert score_baumann(_answers(q2="no")).flags["dehydration"] is False


def test_sensitivity_threshold_is_four():
    """S축 임계=4(설계값): 합 3이면 R, 4면 S."""
    assert score_baumann(_answers(q3="some", q4="some", q5="some")).baumann_type[1] == "R"  # 3
    assert score_baumann(_answers(q3="often", q4="some")).baumann_type[1] == "S"  # 4


def test_subtype_hint_picks_strongest_axis():
    p = score_baumann(_answers(q4="often", q3="some"))  # redness 3 > folliculitis 1
    assert p.subtype_hint == "redness"


def test_safety_gate_passthrough():
    assert score_baumann(_answers(q10="severe")).safety_gate == "severe"
    assert score_baumann(_answers(q10="mild")).safety_gate == "mild"


def test_concern_vector_is_ten_bounded_dims():
    v = score_baumann(_answers()).concern_vector
    assert set(v) == {
        "sebum", "hydration", "pores", "texture", "pigment",
        "redness", "wrinkle", "trouble", "dark_circle", "tone",
    }
    assert all(0 <= n <= 100 for n in v.values())


def test_neutral_baseline_lowers_confidence():
    """q1=neutral → 유분축 신호 약함 → overall_confidence low."""
    assert score_baumann(_answers(q1="neutral")).overall_confidence == "low"
    assert score_baumann(_answers(q1="dry")).overall_confidence == "med"


def test_legacy_skin_type_mapping():
    """기존 2컬럼 호환 파생: combination flag 우선, 그다음 O/D, neutral→normal."""
    assert score_baumann(_answers(q1="tzone_only")).legacy_skin_type == "combination"
    assert score_baumann(_answers(q1="whole_oily")).legacy_skin_type == "oily"
    assert score_baumann(_answers(q1="dry")).legacy_skin_type == "dry"
    assert score_baumann(_answers(q1="neutral")).legacy_skin_type == "normal"


def test_legacy_sensitive_flag_buckets():
    assert score_baumann(_answers()).legacy_sensitive_flag == "none"  # s=0
    assert score_baumann(_answers(q3="some")).legacy_sensitive_flag == "mild"  # s=1
    assert score_baumann(
        _answers(q3="often", q4="often", q6="yes")
    ).legacy_sensitive_flag == "strong"  # s=9


@pytest.mark.parametrize("bad", [
    {"q1": "BOGUS"}, {"q3": "always"}, {"q9": "60s"}, {"q10": "panic"},
])
def test_rejects_codes_outside_closed_set(bad):
    with pytest.raises(ValueError):
        score_baumann(_answers(**bad))


def test_score_baumann_snapshot_stable():
    """대표 입력들의 핵심 출력 고정 — 엔진 경유 리팩터가 동작을 바꾸지 않음을 보장."""
    cases = [
        ({"q1": "whole_oily", "q2": "yes", "q3": "often", "q4": "often", "q5": "some",
          "q6": "yes", "q7": "long", "q8": "yes", "q9": "40s", "q10": "mild",
          "q11": "electric", "q12": "no_sticky"}, "OSPW"),
        ({"q1": "dry", "q2": "no", "q3": "none", "q4": "none", "q5": "none",
          "q6": "none", "q7": "short", "q8": "indoor", "q9": "u20", "q10": "none",
          "q11": "none", "q12": "rich"}, "DRNT"),
        ({"q1": "neutral", "q2": "unsure", "q3": "some", "q4": "some", "q5": "none",
          "q6": "none", "q7": "some", "q8": "mid", "q9": "30s", "q10": "none",
          "q11": "wet", "q12": "any"}, None),
    ]
    for ans, expected_type in cases:
        p = score_baumann(ans)
        if expected_type:
            assert p.baumann_type == expected_type
        # 계약 키 존재 확인
        assert set(p.axes.keys()) == {"oil_dry", "sensitivity", "pigment", "aging"}
        assert "combination" in p.flags and "dehydration" in p.flags
