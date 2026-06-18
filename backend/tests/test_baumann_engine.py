import pytest
from app.services.baumann_engine import load_instrument, validate_answers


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
