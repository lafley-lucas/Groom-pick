"""바우만 빠른 진단 채점 — 결정론·순수(핸드오프 §3). ZERO network / ZERO LLM (B2).

문항은 관찰 가능한 사실만 묻고 타입은 여기서 계산한다(진단 아님 #8). 임계값·가중치는
전부 설계값(데이터 모이면 보정) — 특히 S축 합≥4는 '애매하면 안전하게'의 의도적 저임계.
concern_vector는 Phase1 추정치(설문 기반)이고 Phase2 사진이 같은 슬롯을 덮어쓴다(§6).
닫힌 집합 밖 코드는 ValueError — 자유 텍스트가 채점·저장에 흘러들지 않게.
"""

from __future__ import annotations

from dataclasses import dataclass

# --- 닫힌 집합 (프론트 baumannQuestions.ts 보기 코드와 1:1) ----------------------
Q_CODES: dict[str, tuple[str, ...]] = {
    "q1": ("whole_oily", "tzone_only", "neutral", "dry"),
    "q2": ("yes", "no", "unsure"),
    "q3": ("often", "some", "none"),
    "q4": ("often", "some", "none"),
    "q5": ("often", "some", "none"),
    "q6": ("yes", "some", "none"),
    "q7": ("long", "some", "short"),
    "q8": ("yes", "mid", "indoor"),
    "q9": ("u20", "30s", "40s", "50p"),
    "q10": ("none", "mild", "severe"),
    "q11": ("electric", "wet", "none"),
    "q12": ("no_sticky", "any", "rich"),
}

_OD_BY_Q1 = {"whole_oily": "O", "tzone_only": "O", "neutral": None, "dry": "D"}
_SEBUM_BY_Q1 = {"whole_oily": 90, "tzone_only": 65, "neutral": 40, "dry": 15}
_S_WEIGHT = {"often": 3, "some": 1, "none": 0, "yes": 3}  # q3~q6 공용
# q6(아토피/접촉성)은 subtype 라벨 없이 s 합에만 기여 — 의도적 제외.
_SUBTYPE = {"q3": "folliculitis", "q4": "redness", "q5": "sting_allergic"}
_P_Q7 = {"long": 3, "some": 1, "short": 0}
# q8(자외선 노출/선크림 습관)은 색소(P)와 노화(W) 두 축에 같은 가중으로 들어간다.
_SUN_Q8 = {"yes": 2, "mid": 1, "indoor": 0}
_W_Q9 = {"u20": 0, "30s": 1, "40s": 2, "50p": 3}


# frozen은 필드 재할당만 막는다 — axes/flags/concern_vector dict는 생성 후 변경 금지(관례).
@dataclass(frozen=True)
class BaumannProfile:
    baumann_type: str                 # "OSPW"
    axes: dict[str, dict]             # {oil_dry:{pole,score,confidence}, ...}
    flags: dict[str, bool]           # {combination, dehydration}
    safety_gate: str                 # none|mild|severe
    subtype_hint: str | None         # folliculitis|redness|sting_allergic|None
    concern_vector: dict[str, int]   # 10 dims 0-100
    overall_confidence: str          # low|med (high: Phase 2 photo only)
    grooming_shave: str              # q11
    texture_pref: str                # q12
    legacy_skin_type: str            # dry|oily|combination|normal (기존 2컬럼 호환)
    legacy_sensitive_flag: str       # none|mild|strong


def _validate(answers: dict[str, str]) -> None:
    for key, allowed in Q_CODES.items():
        val = answers.get(key)
        if val not in allowed:
            raise ValueError(f"unknown baumann code: {key}={val!r}")


def _argmax_subtype(answers: dict[str, str]) -> str | None:
    """가장 강한 민감 축의 subtype(동점이면 dict 순서상 먼저 = q3 folliculitis). 전부 0이면 None."""
    best, best_w = None, 0
    for q, subtype in _SUBTYPE.items():
        w = _S_WEIGHT[answers[q]]
        if w > best_w:
            best, best_w = subtype, w
    return best


def _concern_vector(answers: dict[str, str], p: int, w: int) -> dict[str, int]:
    """설문 답 → 10dim concern 강도(0-100, 높을수록 두드러짐). Phase2 사진이 덮어쓸 슬롯(§6)."""
    sebum = _SEBUM_BY_Q1[answers["q1"]]
    # hydration: 높을수록 '건조/속당김' 강함(=수분 부족). q2 dehydration + 건성 baseline.
    hydration = {"yes": 80, "unsure": 55, "no": 30}[answers["q2"]]
    if answers["q1"] == "dry":
        hydration = min(100, hydration + 15)
    return {
        "sebum": sebum,
        "hydration": hydration,
        "pores": min(100, sebum),                       # 유분 프록시
        "texture": 40,                                  # 기본값(Phase2 사진)
        "pigment": min(100, p * 20),                    # p 0~5
        "redness": min(100, _S_WEIGHT[answers["q4"]] * 30),
        "wrinkle": min(100, w * 20),                    # w 0~5
        "trouble": {"none": 10, "mild": 50, "severe": 90}[answers["q10"]],
        "dark_circle": 30,                              # 기본값(Phase2 사진)
        "tone": min(100, _P_Q7[answers["q7"]] * 25),
    }


def _overall_confidence(od: str | None, s: int) -> str:
    """neutral baseline(유분 신호 약함)이거나 S/R 임계(4) 근처면 low — 사진이 정밀화한다."""
    # low|med (high: Phase 2 photo only)
    if od is None:
        return "low"
    if 3 <= s <= 5:
        return "low"
    return "med"


def score_baumann(answers: dict[str, str]) -> BaumannProfile:
    _validate(answers)

    from .baumann_engine import load_instrument, score  # 지연 import(순환 방지)
    _eng = score(load_instrument("baumann_male_12"),
                 [{"question_id": k, "option_id": v} for k, v in answers.items()])
    od = _OD_BY_Q1[answers["q1"]]                 # 표시 점수·combination 판정에 계속 사용
    combination = answers["q1"] == "tzone_only"
    dehydration = answers["q2"] == "yes"
    od_letter = _eng.poles["OD"]                  # 엔진 권위
    od_conf = "med" if od else "low"

    s = sum(_S_WEIGHT[answers[q]] for q in ("q3", "q4", "q5", "q6"))
    sensitivity = _eng.poles["SR"]                # 엔진 권위
    subtype_hint = _argmax_subtype(answers)

    p = _P_Q7[answers["q7"]] + _SUN_Q8[answers["q8"]]
    pigment = _eng.poles["PN"]                    # 엔진 권위

    w = _SUN_Q8[answers["q8"]] + _W_Q9[answers["q9"]]
    aging = _eng.poles["WT"]                      # 엔진 권위

    baumann_type = _eng.type_code                 # 엔진 권위

    if combination:
        legacy_skin_type = "combination"
    elif od == "O":
        legacy_skin_type = "oily"
    elif od == "D":
        legacy_skin_type = "dry"
    else:
        legacy_skin_type = "normal"
    legacy_sensitive_flag = "strong" if s >= 6 else "mild" if s >= 1 else "none"

    return BaumannProfile(
        baumann_type=baumann_type,
        axes={
            "oil_dry": {"pole": od_letter, "score": _SEBUM_BY_Q1[answers["q1"]], "confidence": od_conf},
            "sensitivity": {"pole": sensitivity, "score": s, "confidence": "med"},
            "pigment": {"pole": pigment, "score": p, "confidence": "med"},
            "aging": {"pole": aging, "score": w, "confidence": "med"},
        },
        flags={"combination": combination, "dehydration": dehydration},
        safety_gate=answers["q10"],
        subtype_hint=subtype_hint,
        concern_vector=_concern_vector(answers, p, w),
        overall_confidence=_overall_confidence(od, s),
        grooming_shave=answers["q11"],
        texture_pref=answers["q12"],
        legacy_skin_type=legacy_skin_type,
        legacy_sensitive_flag=legacy_sensitive_flag,
    )
