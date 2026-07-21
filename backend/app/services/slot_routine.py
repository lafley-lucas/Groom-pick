"""pole 기반 slot 라우팅(base+addon) — 순수·결정론(catalog v3 sync spec section 4).

baumann_routine.py(category 어휘)와 병렬 공존. 여긴 slot_id를 낸다. SE-H(수분세럼)는
ADDON_ENABLED에 있고 dehydrated 신호가 있을 때만. 신호원은 애플리케이션 레이어에서 파생
(퀵=q2 flag, 정밀=OD_10 원답) — 엔진 무수정.
"""
from __future__ import annotations

from app.services.baumann_engine import load_instrument

ADDON_ENABLED = {"SE-H"}   # batch 2 확장은 여기에 추가만(주석처리 금지)

_LABEL = {"CL": "클렌징", "TO": "토너", "MO": "보습", "SU": "선크림"}
_TIME = {"CL": "both", "TO": "both", "MO": "both", "SU": "am"}


def resolve_base_slots(poles: dict) -> list[str]:
    oily = poles["OD"] == "O"
    sens = poles["SR"] == "S"
    cleanser = "CL-O" if (oily and not sens) else "CL-S"
    toner = "TO-O" if (oily and not sens) else "TO-S"
    moist = ("MO-OS" if (oily and sens) else
             "MO-O" if oily else
             "MO-DS" if sens else "MO-D")
    suncream = "SU-S" if sens else ("SU-O" if oily else "SU-D")
    return [cleanser, toner, moist, suncream]      # 순서 고정 CL->TO->MO->SU


def resolve_addon_slots(poles: dict, signals: dict) -> list[str]:
    add: list[str] = []
    if "SE-H" in ADDON_ENABLED and signals.get("dehydrated"):
        add.append("SE-H")
    return add


def compose_routine_slots(base: list[str], addon: list[str]) -> list[str]:
    """SE-H 활성 시 토너(index1) 다음에 삽입 -> [CL, TO, SE-H, MO, SU]."""
    out = list(base)
    if "SE-H" in addon:
        out.insert(2, "SE-H")
    return out


def slot_label(slot: str) -> str:
    return "수분세럼" if slot == "SE-H" else _LABEL[slot.split("-")[0]]


def slot_time(slot: str) -> str:
    return "both" if slot == "SE-H" else _TIME[slot.split("-")[0]]


def effect_tags_for_poles(poles: dict) -> list[str]:
    """pole -> 효과태그(노출용). 64문항 instrument의 user_facing_tags 재사용(pole 키 공용)."""
    tags_map = load_instrument("baumann_male_64")["routing"]["user_facing_tags"]
    out: list[str] = []
    for ax in ("OD", "SR", "PN", "WT"):
        for t in tags_map.get(poles.get(ax), []):
            if t not in out:
                out.append(t)
    return out


def _answer_option(answers: list[dict], qid: str) -> str | None:
    for a in answers:
        if a.get("question_id") == qid:
            return a.get("option_id")
    return None


def derive_dehydrated_64(poles: dict, answers: list[dict]) -> bool:
    """정밀(64문항) 수부지 신호: 지성(OD=O) + OD_10='b'(수부지·겉기름 속당김). spec section 4."""
    return poles.get("OD") == "O" and _answer_option(answers, "OD_10") == "b"


def _answer_value(answers: list[dict], qid: str) -> int | None:
    for a in answers:
        if a.get("question_id") == qid:
            return a.get("value")
    return None


def derive_dehydrated_64_v2(poles: dict, answers: list[dict]) -> bool:
    """64v2 수부지 신호(설계값·베타 보정 대상): 지성(OD=O) + OD_15(각질·당김, 역채점 문항)
    raw ≥ 4. v1의 OD_10='b'(겉기름 속당김) 등가 문항이 v2엔 없어 각질·당김 신호로 대체."""
    v = _answer_value(answers, "OD_15")
    return poles.get("OD") == "O" and isinstance(v, int) and v >= 4
