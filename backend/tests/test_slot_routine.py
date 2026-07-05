"""slot 리졸버 — 16타입 pole -> base 4슬롯, SE-H 게이트/순서, 효과태그, 64문항 수부지 파생."""
import pytest

from app.services.slot_routine import (
    ADDON_ENABLED, resolve_base_slots, resolve_addon_slots, compose_routine_slots,
    slot_label, slot_time, effect_tags_for_poles, derive_dehydrated_64,
)


def _poles(code):  # "OSNT" -> {OD:O, SR:S, PN:N, WT:T}
    return {"OD": code[0], "SR": code[1], "PN": code[2], "WT": code[3]}


@pytest.mark.parametrize("code,expected", [
    ("OSNT", ["CL-S", "TO-S", "MO-OS", "SU-S"]),   # 지성+민감
    ("ORPW", ["CL-O", "TO-O", "MO-O", "SU-O"]),    # 지성+저항
    ("DRNT", ["CL-S", "TO-S", "MO-D", "SU-D"]),    # 건성+저항
    ("DSPW", ["CL-S", "TO-S", "MO-DS", "SU-S"]),   # 건성+민감
])
def test_base_slots_match_typemap(code, expected):
    assert resolve_base_slots(_poles(code)) == expected


def test_seh_gated_by_dehydrated_signal():
    assert resolve_addon_slots(_poles("ORPW"), {"dehydrated": True}) == ["SE-H"]
    assert resolve_addon_slots(_poles("ORPW"), {"dehydrated": False}) == []
    assert resolve_addon_slots(_poles("ORPW"), {}) == []
    assert "SE-H" in ADDON_ENABLED


def test_compose_inserts_seh_after_toner():
    base = ["CL-O", "TO-O", "MO-O", "SU-O"]
    assert compose_routine_slots(base, ["SE-H"]) == ["CL-O", "TO-O", "SE-H", "MO-O", "SU-O"]
    assert compose_routine_slots(base, []) == base


def test_label_and_time():
    assert slot_label("CL-O") == "클렌징" and slot_label("SE-H") == "수분세럼"
    assert slot_time("SU-S") == "am" and slot_time("CL-O") == "both" and slot_time("SE-H") == "both"


def test_effect_tags_from_poles_dedup_ordered():
    tags = effect_tags_for_poles(_poles("ORPW"))
    assert tags[0] == "#개기름컷"          # O 우선(OD 먼저)
    assert len(tags) == len(set(tags))     # 중복 제거
    assert "#잡티톤케어" in tags            # P


def test_derive_dehydrated_64():
    ans = [{"question_id": "OD_10", "option_id": "b"}, {"question_id": "SR_01", "option_id": "a"}]
    assert derive_dehydrated_64({"OD": "O"}, ans) is True     # 지성 + 수부지 응답
    assert derive_dehydrated_64({"OD": "D"}, ans) is False    # 건성이면 아님
    assert derive_dehydrated_64({"OD": "O"}, [{"question_id": "OD_10", "option_id": "a"}]) is False
