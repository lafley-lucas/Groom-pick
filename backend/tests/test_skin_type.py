"""피부타입 자가 설문 판정 + 제형 가중치 (핸드오프 copy_skintype PART B). ZERO network / ZERO LLM.

Covers:
  * judge_skin_type(): B3 결정론 판정 — 12개 (Q1,Q2) 전조합 기대표 + Q3 민감 flag 독립성;
  * 수분부족지성: Q1=C(전체 번들)+Q2=A(겨울당김) → combination 분기(v2) + 약산성·순한 클렌저 가중;
  * type_boost(): B5 제형 가중치 — (타입, 카탈로그 카테고리)별 키워드 부스트, 민감 flag는 선크림만.

판정은 결정론(B2: 2차 LLM 금지). 이 테스트가 B3 의사코드와 1:1임을 고정한다(CP-SKIN-2).
"""

from __future__ import annotations

import pytest

from app.services.skin_type import (
    SENSITIVE_FLAGS,
    SKIN_TYPES,
    judge_skin_type,
    type_boost,
)

# --- B3 판정: (Q1, Q2) 전조합 기대표 ----------------------------------------
# combo=2 if Q1==B; dry=(2 if Q1==A)+(2/1/0 for Q2 A/B/C... wait — see service);
# 기대값은 B3 의사코드를 손으로 계산: Q1=A→dry, B→combination; C는 Q2가 가른다
# (A→combination 수분부족지성, B/C→oily); Q1=D도 Q2가 가른다(A→dry, B/C→normal).
FULL_MATRIX = [
    ("A", "A", "dry"),
    ("A", "B", "dry"),
    ("A", "C", "dry"),
    ("B", "A", "combination"),
    ("B", "B", "combination"),
    ("B", "C", "combination"),
    ("C", "A", "combination"),  # 수분부족지성: 전체 번들(C)+겨울당김(A) → 복합성 분기(v2)
    ("C", "B", "oily"),
    ("C", "C", "oily"),
    ("D", "A", "dry"),
    ("D", "B", "normal"),
    ("D", "C", "normal"),
]


@pytest.mark.parametrize("q1,q2,expected", FULL_MATRIX)
def test_judge_full_matrix(q1, q2, expected):
    """CP-SKIN-2: 4타입이 보기 조합대로 정확히 분기 — Q3은 타입에 영향 없음."""
    for q3 in ("A", "B", "C"):
        skin_type, _ = judge_skin_type(q1, q2, q3)
        assert skin_type == expected, f"({q1},{q2},{q3}) -> {skin_type}, want {expected}"
        assert skin_type in SKIN_TYPES


@pytest.mark.parametrize("q3,expected", [("A", "strong"), ("B", "mild"), ("C", "none")])
def test_sensitive_flag_mapping(q3, expected):
    """Q3 → sensitive_flag (B2 매핑). 타입 축과 독립."""
    _, flag = judge_skin_type("D", "C", q3)
    assert flag == expected
    assert flag in SENSITIVE_FLAGS


@pytest.mark.parametrize("q1,q2,q3", [("E", "A", "A"), ("A", "D", "A"), ("A", "A", "D"), ("", "A", "A")])
def test_unknown_codes_raise(q1, q2, q3):
    """닫힌 집합 밖 코드는 ValueError — 임의 문자열이 판정에 흘러들지 않게."""
    with pytest.raises(ValueError):
        judge_skin_type(q1, q2, q3)


# --- B5 제형 가중치: (타입, 카테고리)별 키워드 부스트 -------------------------


def test_oily_boosts_low_ph_cleanser():
    """oily → 약산성/오일컷 클렌저 ↑ (B5)."""
    assert type_boost("코스알엑스 약산성 굿모닝 젤", "gentle_cleanser", "oily", "none") > 0
    assert type_boost("라운드랩 1025 독도 클렌저", "gentle_cleanser", "oily", "none") == 0


def test_dry_boosts_cream_moisturizer():
    """dry → 크림형 보습 ↑ (B5)."""
    assert type_boost("에스트라 아토베리어365 크림", "moisturizer", "dry", "none") > 0
    assert type_boost("아이디얼포맨 퍼펙트 올인원", "moisturizer", "dry", "none") == 0


def test_combination_boosts_light_texture_moisturizer():
    """combination → 부위별(T존 가볍게) = 가벼운 제형 보습 ↑ (B5)."""
    assert type_boost("라운드랩 포맨 1025 독도 올인원 플루이드", "moisturizer", "combination", "none") > 0


def test_combination_boosts_gentle_not_oil_stripping_cleanser():
    """수분부족지성(→combination)은 약산성·순한·저자극 클렌저만 ↑. 오일컷·모공 류는 지성
    전용 — 속당김 피부를 더 벗겨내지 않게. 같은 오일컷 제품이 oily엔 ↑, combination엔 0."""
    assert type_boost("코스알엑스 약산성 굿모닝 젤", "gentle_cleanser", "combination", "none") > 0
    assert type_boost("토리든 다이브인 저자극 클렌저", "gentle_cleanser", "combination", "none") > 0
    oil_cut = "그루밍 모공 오일컷 폼클렌저"
    assert type_boost(oil_cut, "gentle_cleanser", "oily", "none") > 0
    assert type_boost(oil_cut, "gentle_cleanser", "combination", "none") == 0


def test_sensitive_boosts_gentle_sunscreen_for_any_type():
    """sensitive flag → 무향·저자극·무기자차 '선크림'만 ↑ (B5 표 그대로)."""
    for skin_type in SKIN_TYPES:
        assert type_boost("일리윤 저자극 이지워시 선크림", "sunscreen", skin_type, "mild") > 0
        assert type_boost("일리윤 저자극 이지워시 선크림", "sunscreen", skin_type, "strong") > 0
    # flag 없으면(none) 민감 키워드는 부스트가 아니다.
    assert type_boost("일리윤 저자극 이지워시 선크림", "sunscreen", "normal", "none") == 0
    # 민감 flag는 선크림 카테고리에만 작용 — 클렌저의 '저자극'은 dry 규칙(순한 클렌저)의 몫.
    assert type_boost("토리든 다이브인 저자극", "gentle_cleanser", "oily", "strong") == 0


def test_normal_type_without_flag_never_boosts():
    """normal + 민감 없음 = 가중치 0 (기존 T1 큐레이션 그대로)."""
    for name in ("코스알엑스 약산성 굿모닝 젤", "에스트라 아토베리어365 크림", "일리윤 저자극 선크림"):
        for cat in ("gentle_cleanser", "moisturizer", "sunscreen", "toner"):
            assert type_boost(name, cat, "normal", "none") == 0


def test_keyword_only_counts_in_its_category():
    """카테고리 밖 키워드는 무시 — oily의 '약산성'은 클렌저 규칙이지 토너 규칙이 아니다."""
    assert type_boost("에스트라 에이시카365 수분토너 pH4.5 약산성", "toner", "oily", "none") == 0
