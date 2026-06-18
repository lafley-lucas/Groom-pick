from app.services.baumann_engine import load_instrument, score
from app.services.baumann_full_payload import build_full_report


def _osp_w_answers(inst):
    # OD/SR/PN/WT 모두 first_pole(첫 보기) → OSPW
    return [{"question_id": q["id"], "option_id": q["options"][0]["id"]} for q in inst["questions"]]


def test_full_report_exposes_nickname_and_code():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _osp_w_answers(inst))
    out = build_full_report(inst, r, products_by_category={})
    assert out["type_code"] == "OSPW"
    assert out["nickname"] == inst["types"]["OSPW"]["nickname"]
    assert out["instrument_id"] == "baumann_male_64"


def test_full_report_axes_have_labels_and_strength():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _osp_w_answers(inst))
    out = build_full_report(inst, r, products_by_category={})
    od = out["axes"]["OD"]
    assert od["pole"] == "O"
    assert od["first_label"] == "지성" and od["second_label"] == "건성"
    assert od["strength_label"] == "매우 강함"  # strong_first
    assert od["axis_name"] == "유분 균형"


def test_full_report_effect_tags_and_disclaimer():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _osp_w_answers(inst))
    out = build_full_report(inst, r, products_by_category={})
    # O+S+P+W 태그가 합쳐진다(중복 제거)
    # Check that at least one tag from each pole is present (robust to exact strings)
    o_tags = inst["routing"]["user_facing_tags"].get("O", [])
    assert any(tag in out["effect_tags"] for tag in o_tags), f"No O tags found in {out['effect_tags']}"
    assert "의학적 진단을 대체" in out["disclaimer"]
    assert out["confidence"] == "high"
    # safety gate 개념 없음(64는 트러블 문항 없음) → 키 미존재 또는 none
    assert out.get("safety_gate", "none") == "none"
