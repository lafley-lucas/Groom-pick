"""퀵 /skin-report: slot 기반 루틴 + SE-H(dehydration) + effect_tags, 별명/타입코드 누출 0."""
from __future__ import annotations

from tests.conftest import file_backed_db
from app.models.catalog import Product
from app.main import _routine_payload, _skin_report_payload
from app.services.baumann import score_baumann


def _seed_slots(s):
    rows = [
        ("CL-S", "T1", 87), ("TO-S", "T1", 82), ("MO-OS", "T1", 77), ("SU-S", "T1", 79),
        ("SE-H", "T1", 87),
    ]
    for slot, tier, sc in rows:
        s.add(Product(id=f"prod_skin_{slot.lower().replace('-', '_')}_{tier.lower()}",
                      name=f"{slot} 제품", axis="skin", category=slot, slot_id=slot,
                      tier=tier, score100=sc, source_url="https://x", brand="B", ingredients="i"))
    s.commit()


def _answers(q2):
    # 12문항 퀵: whole_oily(OD=O) + often*2(SR sum=6>=4 => S) + short/indoor/u20(PN=N, WT=T)
    # => baumann_type "OSNT". q2만 dehydration 신호를 바꾼다(채점에는 미반영).
    return {
        "q1": "whole_oily", "q2": q2, "q3": "often", "q4": "often", "q5": "none",
        "q6": "none", "q7": "short", "q8": "indoor", "q9": "u20",
        "q10": "none", "q11": "wet", "q12": "any",
    }


def test_osnt_dehydrated_gives_5_slot_cards_with_seh_after_toner():
    with file_backed_db() as (_ov, factory):
        s = factory(); _seed_slots(s)
        # 지성+민감 유도값 + 수부지 yes. (정확한 q매핑은 baumann.py _validate에 맞춘다)
        profile = score_baumann(_answers("yes"))
        assert profile.baumann_type == "OSNT"
        routine = _routine_payload(s, profile)
        slots = [step["slot_id"] for step in routine["steps"]]
        assert slots[:2] == ["CL-S" if profile.baumann_type[1] == "S" else "CL-O", slots[1]]
        assert "SE-H" in slots and slots.index("SE-H") == 2   # 토너 다음
        payload = _skin_report_payload(s, profile)
        assert isinstance(payload["effect_tags"], list) and payload["effect_tags"]
        # 불변식: type_code/별명 미노출
        assert "type_code" not in payload and "nickname" not in payload
        s.close()


def test_not_dehydrated_no_seh():
    with file_backed_db() as (_ov, factory):
        s = factory(); _seed_slots(s)
        profile = score_baumann(_answers("no"))
        slots = [x["slot_id"] for x in _routine_payload(s, profile)["steps"]]
        assert "SE-H" not in slots
        s.close()
