# -*- coding: utf-8 -*-
"""quick_male_12_v2 프로파일 채점 검증 — 핸드오프 §A-3 임계값 + CP-7/CP-10.

임계값(전부 설계값·베타 보정 대상): SR=q3..q6 합(4~20)≥12→S / PN=q7+q8(2~10)≥6→P /
WT=q8+q9(2~10)≥6→W / OD=q1 카테고리(기존 로직). 경계(±1)는 weak(경계) 표시.
"""
from __future__ import annotations

import pytest

from app.services.baumann_engine import load_instrument, score_v2
from app.services.baumann_quick_v2 import score_quick_v2
from app.services.slot_routine import effect_tags_for_poles, resolve_base_slots


def _answers12(*, q1="neutral", q2="no", q3=1, q4=1, q5=1, q6=1, q7=1, q8=1,
               q9="30s", q10="none", q11="electric", q12="any") -> list[dict]:
    out = [{"question_id": k, "option_id": v}
           for k, v in (("q1", q1), ("q2", q2), ("q9", q9), ("q10", q10),
                        ("q11", q11), ("q12", q12))]
    out += [{"question_id": k, "value": v}
            for k, v in (("q3", q3), ("q4", q4), ("q5", q5), ("q6", q6),
                         ("q7", q7), ("q8", q8))]
    return out


# --- OD (q1 카테고리 — 기존 로직 유지) ---------------------------------------

def test_od_from_q1_categories():
    assert score_quick_v2(_answers12(q1="whole_oily")).profile.baumann_type[0] == "O"
    assert score_quick_v2(_answers12(q1="tzone_only")).profile.baumann_type[0] == "O"
    assert score_quick_v2(_answers12(q1="dry")).profile.baumann_type[0] == "D"


def test_q1_flags_and_legacy():
    r = score_quick_v2(_answers12(q1="tzone_only", q2="yes"))
    assert r.profile.flags == {"combination": True, "dehydration": True}
    assert r.profile.legacy_skin_type == "combination"
    n = score_quick_v2(_answers12(q1="neutral"))
    assert n.profile.legacy_skin_type == "normal"
    assert n.strengths["OD"] == "weak"           # neutral = 경계
    assert n.profile.overall_confidence == "low"  # 유분 신호 약함(v1 동작 유지)


# --- SR: q3+q4+q5+q6, ≥12 → S ("전부 보통(3)이면 S") -------------------------

def test_sr_threshold_all_3_is_sensitive():
    r = score_quick_v2(_answers12(q3=3, q4=3, q5=3, q6=3, q7=4, q8=4))
    assert r.profile.baumann_type[1] == "S"      # 합 12
    assert r.strengths["SR"] == "weak"           # 경계(11~13)


def test_sr_11_is_resistant_but_weak():
    r = score_quick_v2(_answers12(q3=3, q4=3, q5=3, q6=2))
    assert r.profile.baumann_type[1] == "R"      # 합 11
    assert r.strengths["SR"] == "weak"


def test_sr_extremes_not_weak():
    hi = score_quick_v2(_answers12(q3=5, q4=5, q5=5, q6=5))
    assert hi.profile.baumann_type[1] == "S" and hi.strengths["SR"] == "moderate_first"
    lo = score_quick_v2(_answers12(q3=1, q4=1, q5=1, q6=1))
    assert lo.profile.baumann_type[1] == "R" and lo.strengths["SR"] == "moderate_second"


# --- PN: q7+q8 ≥6 → P / WT: q8+q9 ≥6 → W ------------------------------------

def test_pn_boundary():
    assert score_quick_v2(_answers12(q7=3, q8=3)).profile.baumann_type[2] == "P"   # 6
    assert score_quick_v2(_answers12(q7=3, q8=2)).profile.baumann_type[2] == "N"   # 5


def test_wt_uses_q8_and_new_q9_weights():
    # q9 40대=4 + q8=2 → 6 → W
    assert score_quick_v2(_answers12(q8=2, q9="40s")).profile.baumann_type[3] == "W"
    # 30대=2 + q8=1 → 3 → T
    assert score_quick_v2(_answers12(q8=1, q9="30s")).profile.baumann_type[3] == "T"
    # 50대+=5 + q8=1 → 6 → W (연령만으로 경계 도달)
    assert score_quick_v2(_answers12(q8=1, q9="50p")).profile.baumann_type[3] == "W"


# --- 게이트·프로필 패스스루 --------------------------------------------------

def test_gate_and_profile_passthrough():
    r = score_quick_v2(_answers12(q10="severe", q11="wet", q12="rich"))
    assert r.profile.safety_gate == "severe"
    assert r.profile.grooming_shave == "wet"
    assert r.profile.texture_pref == "rich"


# --- CP-10: 전부 3(보통) → S + confidence low --------------------------------

def test_cp10_all_3_low_confidence():
    r = score_quick_v2(_answers12(q1="neutral", q2="unsure", q3=3, q4=3, q5=3,
                                  q6=3, q7=3, q8=3))
    assert r.profile.baumann_type[1] == "S"
    assert r.profile.overall_confidence == "low"


# --- subtype·concern_vector --------------------------------------------------

def test_subtype_argmax_and_none():
    assert score_quick_v2(_answers12(q3=4, q4=3, q5=3)).profile.subtype_hint == "folliculitis"
    assert score_quick_v2(_answers12(q3=2, q4=5, q5=3)).profile.subtype_hint == "redness"
    assert score_quick_v2(_answers12(q3=2, q4=2, q5=2)).profile.subtype_hint is None


def test_concern_vector_bounds_and_trouble():
    r = score_quick_v2(_answers12(q10="severe", q7=5, q8=5, q9="50p"))
    cv = r.profile.concern_vector
    assert cv["trouble"] == 90
    assert all(0 <= v <= 100 for v in cv.values())


# --- CP-7: 라우팅 단일화(12v2 == 64v2, pole 동일 시) --------------------------

def test_cp7_routing_parity_with_64v2():
    quick = score_quick_v2(_answers12(q1="whole_oily", q3=5, q4=5, q5=5, q6=5,
                                      q7=5, q8=5, q9="50p"))
    assert quick.profile.baumann_type == "OSPW"

    inst64 = load_instrument("baumann_male_64_v2")
    answers64 = []
    for q in inst64["questions"]:
        if q.get("format") == "likert5":
            answers64.append({"question_id": q["id"], "value": 1 if q.get("reverse") else 5})
        elif q["id"] == "WT_06":
            answers64.append({"question_id": q["id"], "option_id": "d"})
        else:
            answers64.append({"question_id": q["id"], "option_id": "none"})
    full = score_v2(inst64, answers64, duration_sec=300)
    assert full.type_code == "OSPW"

    poles_q = {"OD": "O", "SR": "S", "PN": "P", "WT": "W"}
    assert resolve_base_slots(poles_q) == resolve_base_slots(full.poles)
    assert effect_tags_for_poles(poles_q) == effect_tags_for_poles(full.poles)


# --- 검증 --------------------------------------------------------------------

def test_invalid_answers_rejected():
    with pytest.raises(ValueError):
        score_quick_v2(_answers12(q1="not_a_code"))
    with pytest.raises(ValueError):
        score_quick_v2(_answers12()[:-1])
