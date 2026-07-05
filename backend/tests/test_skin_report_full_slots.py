"""정밀 /skin-report-full: 제품이 slot 소스, care_directions/별명/type_code는 유지."""
from __future__ import annotations

from app.services.baumann_engine import load_instrument, score
from app.services.baumann_full_payload import build_full_report


def _answers_all(opt="a", od10="a"):
    inst = load_instrument("baumann_male_64")
    out = []
    for q in inst["questions"]:
        oid = od10 if q["id"] == "OD_10" else opt
        # 해당 문항에 그 옵션이 없으면 첫 옵션으로 폴백
        valid = {o["id"] for o in q["options"]}
        out.append({"question_id": q["id"], "option_id": oid if oid in valid else next(iter(valid))})
    return inst, out


def test_products_come_from_slot_order_and_copy_preserved():
    inst, answers = _answers_all(opt="a", od10="b")   # 대부분 a(높은 점수=지성/민감/색소/주름)
    result = score(inst, answers)
    poles = result.poles
    products_by_slot = {"CL-S": [{"id": "x", "name": "클렌저", "source_url": "https://x"}]}
    slot_order = ["CL-S", "TO-S", "MO-OS", "SU-S"]
    payload = build_full_report(inst, result, products_by_slot, routing=None, slot_order=slot_order)
    assert payload["products"] and payload["products"][0]["id"] == "x"
    # 정밀은 별명/타입코드/조언 유지(D3)
    assert payload["type_code"] == result.type_code
    assert payload["nickname"]
    assert isinstance(payload["care_directions"], list)
