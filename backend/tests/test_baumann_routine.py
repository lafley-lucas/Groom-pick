"""루틴 라우팅(base+addon) + concern_vector 적합도 부스트 — 순수·결정론.

resolve_routine은 핸드오프 §4 그대로. concern_keyword_boost는 §4 '적합도'의 seam
(현재 이름-키워드 근사, 카탈로그 concern 컬럼 생기면 교체). severe는 제품 차단.
"""

import pytest

from app.services.baumann_routine import (
    resolve_routine,
    concern_keyword_boost,
    routine_categories,
)


def test_severe_blocks_products():
    r = resolve_routine("OSPW", "severe", {"combination": False, "dehydration": False})
    assert r["base"] == "SAFE_DERM"
    assert r["addons"] == []


@pytest.mark.parametrize("type_,expected_base", [
    ("OSNT", "oily_sensitive"),
    ("ORNT", "oily_resistant"),
    ("DSNT", "dry_sensitive"),
    ("DRNT", "dry_resistant"),
])
def test_base_from_od_and_sensitivity(type_, expected_base):
    r = resolve_routine(type_, "none", {"combination": False, "dehydration": False})
    assert r["base"] == expected_base


def test_addons_from_axes_and_flags():
    r = resolve_routine(
        "OSPW", "none", {"combination": True, "dehydration": True}
    )
    assert set(r["addons"]) == {"aging", "pigment_care", "zone_split", "hydration_boost"}


def test_no_addons_for_plain_type():
    r = resolve_routine("ORNT", "none", {"combination": False, "dehydration": False})
    assert r["addons"] == []


def test_routine_categories_core_plus_addon():
    """base 코어 + hydration_boost가 toner 단계를 더한다. severe면 빈 리스트."""
    cats = routine_categories("oily_sensitive", ["hydration_boost"])
    assert "gentle_cleanser" in cats and "moisturizer" in cats and "sunscreen" in cats
    assert "soothing" in cats          # sensitive base
    assert "toner" in cats             # hydration_boost
    assert routine_categories("oily_sensitive", ["hydration_boost"]) == [
        "gentle_cleanser", "soothing", "moisturizer", "sunscreen", "toner"
    ]
    assert routine_categories("SAFE_DERM", []) == []


def test_concern_boost_only_when_strong_and_keyword_matches():
    """강한 concern(>=60) + 카테고리 + 이름 키워드가 모두 맞을 때만 +1(결정론)."""
    strong_oil = {"sebum": 90}
    assert concern_keyword_boost("코스알엑스 약산성 젤", "gentle_cleanser", strong_oil) == 1
    # 키워드 불일치 → 0
    assert concern_keyword_boost("순한 크림 클렌저", "gentle_cleanser", strong_oil) == 0
    # 약한 concern(<60) → 0 (부스트 안 함)
    assert concern_keyword_boost("코스알엑스 약산성 젤", "gentle_cleanser", {"sebum": 40}) == 0
    # 카테고리 불일치 → 0
    assert concern_keyword_boost("진정 시카 크림", "gentle_cleanser", {"redness": 90}) == 0


def test_concern_boost_threshold_boundary():
    # 임계 경계(설계값 60): 정확히 60이면 부스트, 59면 안 함.
    assert concern_keyword_boost("코스알엑스 약산성 젤", "gentle_cleanser", {"sebum": 60}) == 1
    assert concern_keyword_boost("코스알엑스 약산성 젤", "gentle_cleanser", {"sebum": 59}) == 0


def test_resolve_routine_raises_on_unknown_axes():
    """첫 두 글자가 유효한 O/D·S/R 조합이 아니면 ValueError를 올린다."""
    with pytest.raises(ValueError, match="unknown baumann axes"):
        resolve_routine("XXNT", "none", {"combination": False, "dehydration": False})


def test_concern_boost_is_deterministic():
    v = {"redness": 90}
    a = concern_keyword_boost("시카 수딩 토너", "soothing", v)
    b = concern_keyword_boost("시카 수딩 토너", "soothing", v)
    assert a == b == 1
