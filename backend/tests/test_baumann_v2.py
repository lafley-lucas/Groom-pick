# -*- coding: utf-8 -*-
"""v2 리커트 채점(score_v2) + 퀵 v2 프로파일 검증 — 핸드오프 CP-5/6/7/10.

v1 엔진·11664 패리티는 동결(test_baumann_engine.py) — 여긴 v2 계약만 다룬다.
"""
from __future__ import annotations

import pytest

from app.services.baumann_engine import load_instrument, score_v2

INST64 = load_instrument("baumann_male_64_v2")


def _answers64(likert_value: int = 3, *, age: str = "a", gate: str = "none",
               overrides: dict[str, int] | None = None) -> list[dict]:
    out: list[dict] = []
    for q in INST64["questions"]:
        if q.get("format") == "likert5":
            out.append({"question_id": q["id"], "value": (overrides or {}).get(q["id"], likert_value)})
        elif q["id"] == "WT_06":
            out.append({"question_id": q["id"], "option_id": age})
        elif q["id"] == "GATE_TROUBLE":
            out.append({"question_id": q["id"], "option_id": gate})
    return out


# --- CP-5 역채점 -------------------------------------------------------------

def test_cp5_all_5_reverses_od15_and_wt13():
    r = score_v2(INST64, _answers64(5, age="d"), duration_sec=300)
    # OD: 15문항×5 + OD_15(6-5=1) = 76 (80이 아님 — 반전 확인)
    assert r.axis_sums["OD"] == 76
    # WT: 리커트 14×5 + WT_13(6-5=1) + 나이 d(5) = 76
    assert r.axis_sums["WT"] == 76
    assert r.axis_sums["SR"] == 80 and r.axis_sums["PN"] == 80
    assert r.type_code == "OSPW"


def test_cp5_all_1_gives_20():
    r = score_v2(INST64, _answers64(1, age="a"), duration_sec=300)
    assert r.axis_sums["OD"] == 20   # 15×1 + OD_15(6-1=5)
    assert r.axis_sums["WT"] == 20   # 14×1 + WT_13(5) + 나이 a(1)
    assert r.type_code == "DRNT"


# --- CP-6 경계(47 vs 48) -----------------------------------------------------

def test_cp6_boundary_47_48_flips_pole_both_weak():
    base = _answers64(3, age="a")  # SR 전 문항 3 → 합 48
    r48 = score_v2(INST64, base, duration_sec=300)
    assert r48.axis_sums["SR"] == 48
    assert r48.poles["SR"] == "S"
    assert r48.strengths["SR"] == "weak"

    r47 = score_v2(INST64, _answers64(3, age="a", overrides={"SR_01": 2}), duration_sec=300)
    assert r47.axis_sums["SR"] == 47
    assert r47.poles["SR"] == "R"
    assert r47.strengths["SR"] == "weak"


# --- 품질 체크(CP-10 재료) ---------------------------------------------------

def test_straight_lining_flag_on_all_3():
    r = score_v2(INST64, _answers64(3), duration_sec=300)
    assert "straight_lining" in r.quality_flags


def test_speeding_flag_under_90s():
    varied = {q["id"]: (i % 5) + 1 for i, q in enumerate(INST64["questions"])
              if q.get("format") == "likert5"}
    r = score_v2(INST64, _answers64(overrides=varied), duration_sec=80)
    assert "speeding" in r.quality_flags
    assert "straight_lining" not in r.quality_flags


def test_no_flags_on_varied_normal_duration():
    varied = {q["id"]: (i % 5) + 1 for i, q in enumerate(INST64["questions"])
              if q.get("format") == "likert5"}
    r = score_v2(INST64, _answers64(overrides=varied), duration_sec=240)
    assert r.quality_flags == ()


# --- 게이트(F-7) -------------------------------------------------------------

def test_gate_severe_surfaces_in_result():
    r = score_v2(INST64, _answers64(3, gate="severe"), duration_sec=300)
    assert r.gate == "severe"


def test_gate_default_none():
    r = score_v2(INST64, _answers64(3), duration_sec=300)
    assert r.gate == "none"


# --- 검증(닫힌 집합) ---------------------------------------------------------

def test_missing_answer_rejected():
    answers = _answers64(3)[:-1]  # GATE 누락
    with pytest.raises(ValueError):
        score_v2(INST64, answers)


def test_value_out_of_range_rejected():
    with pytest.raises(ValueError):
        score_v2(INST64, _answers64(3, overrides={"OD_01": 6}))
    with pytest.raises(ValueError):
        score_v2(INST64, _answers64(3, overrides={"OD_01": 0}))


def test_likert_without_value_rejected():
    answers = _answers64(3)
    for a in answers:
        if a["question_id"] == "OD_01":
            del a["value"]
            a["option_id"] = "a"
    with pytest.raises(ValueError):
        score_v2(INST64, answers)


def test_unknown_question_rejected():
    answers = _answers64(3) + [{"question_id": "ZZ_99", "value": 3}]
    with pytest.raises(ValueError):
        score_v2(INST64, answers)


def test_unknown_gate_option_rejected():
    with pytest.raises(ValueError):
        score_v2(INST64, _answers64(3, gate="whatever"))


# --- 인터리브 ·게이트 배치(A-2/F-7, 서빙 순서 그대로) -------------------------

def test_64v2_no_consecutive_same_axis_and_gate_last():
    qs = INST64["questions"]
    assert qs[-1]["id"] == "GATE_TROUBLE"
    axes = [q.get("axis") for q in qs if q.get("axis")]
    for a, b in zip(axes, axes[1:]):
        assert a != b
