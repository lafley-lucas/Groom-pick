import pytest
from app.services.baumann_engine import load_instrument, validate_answers, score


def test_load_instrument_64_has_64_questions():
    inst = load_instrument("baumann_male_64")
    assert len(inst["questions"]) == 64
    assert inst["scoring"]["order"] == ["OD", "SR", "PN", "WT"]


def test_load_instrument_unknown_raises():
    with pytest.raises(KeyError):
        load_instrument("nope")


def test_validate_rejects_unknown_option():
    inst = load_instrument("baumann_male_64")
    with pytest.raises(ValueError):
        validate_answers(inst, [{"question_id": "OD_01", "option_id": "z"}])


def test_validate_rejects_unknown_question():
    inst = load_instrument("baumann_male_64")
    with pytest.raises(ValueError):
        validate_answers(inst, [{"question_id": "XX_99", "option_id": "a"}])


def test_validate_accepts_full_valid_answer_set():
    inst = load_instrument("baumann_male_64")
    answers = [{"question_id": q["id"], "option_id": q["options"][0]["id"]} for q in inst["questions"]]
    assert validate_answers(inst, answers) is None


def _all_a_answers(inst):
    # 모든 문항 첫 보기(=score 4, 전부 first_pole)
    return [{"question_id": q["id"], "option_id": q["options"][0]["id"]} for q in inst["questions"]]


def test_score_64_all_first_option_is_OSPW_strong():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _all_a_answers(inst))
    assert r.type_code == "OSPW"
    assert r.axis_sums == {"OD": 64, "SR": 64, "PN": 64, "WT": 64}
    assert r.poles == {"OD": "O", "SR": "S", "PN": "P", "WT": "W"}
    assert r.strengths["OD"] == "strong_first"


def test_score_64_all_last_option_is_DRNT():
    inst = load_instrument("baumann_male_64")
    answers = [{"question_id": q["id"], "option_id": q["options"][-1]["id"]} for q in inst["questions"]]
    r = score(inst, answers)
    assert r.type_code == "DRNT"
    assert r.poles == {"OD": "D", "SR": "R", "PN": "N", "WT": "T"}
    assert r.strengths["OD"] == "strong_second"


def test_score_64_midpoint_goes_first_pole():
    # 축 합이 정확히 midpoint(40)면 first_pole (pole_rule: >= midpoint).
    inst = load_instrument("baumann_male_64")
    # 각 축 16문항: 8개 score4 + 8개 score... 대신 합 40 만들기: 16문항 평균 2.5
    # 간단히: 각 문항 option 중 score 합이 축당 40이 되도록 보기 선택은 복잡 → 합산만 단위 테스트.
    from app.services.baumann_engine import _pole_for
    axis_cfg = inst["axes"]["OD"]
    assert _pole_for(40, axis_cfg, inst["scoring"]) == "O"
    assert _pole_for(39, axis_cfg, inst["scoring"]) == "D"


import itertools
from app.services.baumann import score_baumann, Q_CODES


def test_baumann_12_poles_match_legacy_exhaustive():
    """엔진(baumann_male_12) poles == 기존 score_baumann poles — 모든 입력 조합."""
    inst = load_instrument("baumann_male_12")
    # 조합 폭 축소: 축에 기여하는 문항만 전수, 비채점 문항은 대표값 고정.
    axis_keys = ["q1", "q3", "q4", "q5", "q6", "q7", "q8", "q9"]
    fixed = {"q2": "no", "q10": "none", "q11": "electric", "q12": "any"}
    domains = [Q_CODES[k] for k in axis_keys]
    for combo in itertools.product(*domains):
        ans = dict(zip(axis_keys, combo)) | fixed
        legacy = score_baumann(ans)
        engine = score(inst, [{"question_id": k, "option_id": v} for k, v in ans.items()])
        assert engine.type_code == legacy.baumann_type, (ans, engine.type_code, legacy.baumann_type)
