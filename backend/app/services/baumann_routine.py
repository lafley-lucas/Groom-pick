"""추천 루틴 라우팅(base+addon) + concern_vector 적합도 — 결정론·순수(핸드오프 §4).

16타입을 4 base + 4 addon 모듈로 합성한다(SKU 증설 0). severe 게이트는 제품추천을
완전히 차단(피부과 권유). concern_keyword_boost는 §4 '적합도'의 단일 진입점(seam):
지금은 이름-키워드 근사이고, 카탈로그에 concern 속성 컬럼이 생기면 이 함수만 교체한다.

⚠️ pigment_care는 자외선 차단·저자극만 — '미백/잡티 차단' 효능 단정 금지(§4·§7).
"""

from __future__ import annotations

# base = (O/D, S/R). 카테고리는 카탈로그 어휘(gentle_cleanser/moisturizer/sunscreen/soothing/toner).
_BASE_BY_AXES = {
    ("O", "S"): "oily_sensitive",
    ("O", "R"): "oily_resistant",
    ("D", "S"): "dry_sensitive",
    ("D", "R"): "dry_resistant",
}

_BASE_CATEGORIES = {
    "oily_sensitive": ["gentle_cleanser", "soothing", "moisturizer", "sunscreen"],
    "oily_resistant": ["gentle_cleanser", "moisturizer", "sunscreen"],
    "dry_sensitive": ["gentle_cleanser", "soothing", "moisturizer", "sunscreen"],
    "dry_resistant": ["gentle_cleanser", "moisturizer", "sunscreen"],
}

# addon은 새 SKU가 아니라 단계 추가/강조. hydration_boost만 toner 단계를 더한다.
_ADDON_CATEGORIES = {
    "aging": [],
    "pigment_care": [],
    "zone_split": [],
    "hydration_boost": ["toner"],
}

# build_routine_steps(엔드포인트, task 4)가 소비 — 단계별 아침/저녁 칩.
# 단계별 시간대(아침/저녁 칩). gentle_cleanser/moisturizer/toner=both, sunscreen=am, soothing=pm.
CATEGORY_TIME = {
    "gentle_cleanser": "both",
    "toner": "both",
    "moisturizer": "both",
    "sunscreen": "am",
    "soothing": "pm",
}

# concern_vector dim → (작용 카테고리, 제품명 부스트 키워드). seam: 이 표가 적합도의 전부.
_CONCERN_KEYWORDS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "sebum": (("gentle_cleanser",), ("약산성", "오일컷", "모공", "포어")),
    "hydration": (("moisturizer", "toner"), ("수분", "크림", "히알", "세라마이드")),
    "redness": (("soothing",), ("진정", "시카", "판테놀", "수딩")),
    "pigment": (("sunscreen",), ("무기자차", "톤업", "비타민")),
    "wrinkle": (("moisturizer",), ("탄력", "펩타이드", "리프팅")),
}
_STRONG = 60  # 이 이상이면 '강한 concern' — 그때만 부스트(설계값)


def resolve_routine(baumann_type: str, gate: str, flags: dict[str, bool]) -> dict:
    """(타입, 게이트, 플래그) → {base, addons[]}. severe는 SAFE_DERM(제품 차단)."""
    if gate == "severe":
        return {"base": "SAFE_DERM", "addons": []}
    od, sens = baumann_type[0], baumann_type[1]
    if (od, sens) not in _BASE_BY_AXES:
        raise ValueError(f"unknown baumann axes: {baumann_type!r} (expected [OD][SR]..)")
    base = _BASE_BY_AXES[(od, sens)]
    addons: list[str] = []
    if baumann_type[3] == "W":
        addons.append("aging")
    if baumann_type[2] == "P":
        addons.append("pigment_care")
    if flags.get("combination"):
        addons.append("zone_split")
    if flags.get("dehydration"):
        addons.append("hydration_boost")
    return {"base": base, "addons": addons}


def routine_categories(base: str, addons: list[str]) -> list[str]:
    """base + addon → 카테고리 순서(중복 제거). SAFE_DERM → []."""
    if base == "SAFE_DERM":
        return []
    ordered: list[str] = list(_BASE_CATEGORIES.get(base, []))
    for addon in addons:
        for cat in _ADDON_CATEGORIES.get(addon, []):
            if cat not in ordered:
                ordered.append(cat)
    return ordered


def concern_keyword_boost(name: str, category: str, concern_vector: dict[str, int]) -> int:
    """제품 1개의 concern 적합도(0/1/2…). 강한 concern + 카테고리 + 이름 키워드가 맞을 때 +1.

    ⚠️ SEAM: 현재는 이름-키워드 근사(카탈로그에 concern 속성 컬럼이 없어서). 제품 데이터가
    고도화되면(예: Product.concern_tags) 이 함수만 속성 매칭으로 교체하면 된다 —
    호출부(build_routine_steps)는 그대로. type_boost(services/skin_type.py)와 동일 패턴.
    """
    boost = 0
    for dim, (cats, kws) in _CONCERN_KEYWORDS.items():
        if category in cats and concern_vector.get(dim, 0) >= _STRONG:
            if any(k in name for k in kws):
                boost += 1
    return boost
