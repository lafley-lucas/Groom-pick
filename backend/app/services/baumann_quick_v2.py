# -*- coding: utf-8 -*-
"""quick_male_12_v2 채점 — 리커트(q3~q8) + 선지형 혼합, 핸드오프 §A-3.

pole/type_code 권위는 score_v2(엔진). 여기는 프로파일 합성만: 플래그·게이트·subtype·
concern_vector·경계(weak) 합성 — 임계값 전부 설계값(베타 N≥20에서 보정).
v1 score_baumann은 동결(구버전 클라 호환) — 이 모듈은 v2 전용.
"""
from __future__ import annotations

from dataclasses import dataclass

from .baumann import _OD_BY_Q1, _SEBUM_BY_Q1, BaumannProfile
from .baumann_engine import ScoreResultV2, load_instrument, score_v2

_SUBTYPE = {"q3": "folliculitis", "q4": "redness", "q5": "sting_allergic"}
# 경계 밴드(임계 ±1): SR 임계 12, PN·WT 임계 6. weak면 화면에 "경계" + 정밀 CTA 강조.
_WEAK_RANGE = {"SR": (11, 13), "PN": (5, 7), "WT": (5, 7)}


@dataclass(frozen=True)
class QuickV2Result:
    profile: BaumannProfile
    engine: ScoreResultV2
    strengths: dict  # AxisSpectrum용 합성 밴드(12v2엔 strength_bands가 없어 여기서 합성)


def _clamp(v: float) -> int:
    return max(0, min(100, round(v)))


def _strength(axis: str, pole_is_first: bool, axis_sum: int) -> str:
    lo, hi = _WEAK_RANGE[axis]
    if lo <= axis_sum <= hi:
        return "weak"
    return "moderate_first" if pole_is_first else "moderate_second"


def score_quick_v2(answers: list[dict], *, duration_sec: float | None = None) -> QuickV2Result:
    inst = load_instrument("quick_male_12_v2")
    eng = score_v2(inst, answers, duration_sec=duration_sec)  # 검증·합산·게이트 여기서

    by_id = {a.get("question_id"): a for a in answers}
    opt = {k: by_id[k].get("option_id") for k in ("q1", "q2", "q9", "q10", "q11", "q12")}
    lik = {k: by_id[k].get("value") for k in ("q3", "q4", "q5", "q6", "q7", "q8")}

    od = _OD_BY_Q1[opt["q1"]]                    # 표시·legacy용(neutral→None)
    combination = opt["q1"] == "tzone_only"
    dehydration = opt["q2"] == "yes"
    sr_sum, pn_sum, wt_sum = (eng.axis_sums[a] for a in ("SR", "PN", "WT"))

    strengths = {
        "OD": "weak" if od is None else
              ("moderate_first" if eng.poles["OD"] == "O" else "moderate_second"),
        "SR": _strength("SR", eng.poles["SR"] == "S", sr_sum),
        "PN": _strength("PN", eng.poles["PN"] == "P", pn_sum),
        "WT": _strength("WT", eng.poles["WT"] == "W", wt_sum),
    }

    # v1 _overall_confidence와 같은 취지: 유분 신호 약함/민감 경계/무성의 응답 → low.
    lo, hi = _WEAK_RANGE["SR"]
    confidence = "low" if (eng.quality_flags or od is None or lo <= sr_sum <= hi) else "med"

    # subtype: 민감 리커트 중 가장 강한 축(≥3만 인정, 동점이면 q3 folliculitis).
    subtype, best = None, 2
    for q, name in _SUBTYPE.items():
        if lik[q] > best:
            subtype, best = name, lik[q]

    sebum = _SEBUM_BY_Q1[opt["q1"]]
    hydration = {"yes": 80, "unsure": 55, "no": 30}[opt["q2"]]
    if opt["q1"] == "dry":
        hydration = min(100, hydration + 15)
    concern_vector = {
        "sebum": sebum,
        "hydration": hydration,
        "pores": min(100, sebum),
        "texture": 40,                               # 기본값(Phase2 사진)
        "pigment": _clamp((pn_sum - 2) * 12.5),      # 2~10 → 0~100
        "redness": _clamp((lik["q4"] - 1) * 25),     # 1~5 → 0~100
        "wrinkle": _clamp((wt_sum - 2) * 12.5),
        "trouble": {"none": 10, "mild": 50, "severe": 90}[opt["q10"]],
        "dark_circle": 30,                           # 기본값(Phase2 사진)
        "tone": _clamp((lik["q7"] - 1) * 25),
    }

    if combination:
        legacy_skin_type = "combination"
    elif od == "O":
        legacy_skin_type = "oily"
    elif od == "D":
        legacy_skin_type = "dry"
    else:
        legacy_skin_type = "normal"
    # SR 4~20 스케일 재배치(설계값): 평균 3.75↑ strong / 평균 2↑ mild.
    legacy_sensitive_flag = "strong" if sr_sum >= 15 else "mild" if sr_sum >= 8 else "none"

    profile = BaumannProfile(
        baumann_type=eng.type_code,
        axes={
            "oil_dry": {"pole": eng.poles["OD"], "score": sebum,
                        "confidence": "med" if od else "low"},
            "sensitivity": {"pole": eng.poles["SR"], "score": sr_sum, "confidence": "med"},
            "pigment": {"pole": eng.poles["PN"], "score": pn_sum, "confidence": "med"},
            "aging": {"pole": eng.poles["WT"], "score": wt_sum, "confidence": "med"},
        },
        flags={"combination": combination, "dehydration": dehydration},
        safety_gate=eng.gate,
        subtype_hint=subtype,
        concern_vector=concern_vector,
        overall_confidence=confidence,
        grooming_shave=opt["q11"],
        texture_pref=opt["q12"],
        legacy_skin_type=legacy_skin_type,
        legacy_sensitive_flag=legacy_sensitive_flag,
    )
    return QuickV2Result(profile=profile, engine=eng, strengths=strengths)
