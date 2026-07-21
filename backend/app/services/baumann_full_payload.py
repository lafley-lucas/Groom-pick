"""64문항 ScoreResult → 정밀 피부 유형 리포트 payload(spec §3.3). 순수·DB 무관.

타입코드/별명은 정밀 리포트에서만 노출(D3). 추천은 4 poles → 기존 baumann_routine 재사용,
제품은 링크아웃만. 신호등·숫자 헤드라인 금지(엔진 계약). safety_gate 개념 없음(트러블 문항 부재).
"""
from __future__ import annotations

from .baumann_engine import ScoreResult
from .baumann_routine import resolve_routine

_STRENGTH_LABEL = {
    "strong_first": "매우 강함",
    "moderate_first": "뚜렷함",
    "weak": "약함(경계)",
    "moderate_second": "뚜렷함(반대극)",
    "strong_second": "매우 강함(반대극)",
    "": "",
}

# addon → 핵심 관리 방향 한 줄(성분 효능 단정 금지 — '~중심', '~우선' 톤).
_CARE_LINE = {
    "aging": "탄력·잔주름 케어를 루틴에 더해요(레티노이드는 낮은 농도부터).",
    "pigment_care": "자외선 차단을 우선해요 — 색소가 더 짙어지지 않게 막는 게 먼저예요.",
    "zone_split": "T존·U존을 나눠 관리하면 번들거림과 당김을 같이 잡아요.",
    "hydration_boost": "토너 한 단계로 속당김을 채워 줘요.",
}
# §B-3-8 문구 그대로 — 설문 기반 리포트이므로 '자가 인지'(v1 '시각 인지'에서 교정).
_DISCLAIMER = "이 리포트는 자가 인지·관리 방향용이며 의학적 진단을 대체하지 않습니다."


def build_full_report(instrument: dict, result: ScoreResult, products_by_slot: dict,
                       routing=None, slot_order=None, *, confidence: str = "high",
                       safety_gate: str = "none", estimate: bool = False) -> dict:
    """v2 확장: confidence(품질 플래그 반영)·safety_gate(F-7 게이트)·estimate(12문항
    '간단 체크 기반 추정' 배지, F-4). 기본값이 기존 v1 호출과 동일 — 하위호환."""
    code = result.type_code
    axes_cfg = instrument["axes"]
    if routing is None:
        routing = resolve_routine(code, gate="none", flags={})

    axes_out = {}
    for ax, cfg in axes_cfg.items():
        band = result.strengths.get(ax, "")
        axes_out[ax] = {
            "axis_name": cfg["name"],
            "first_label": cfg["first_label"],
            "second_label": cfg["second_label"],
            "pole": result.poles[ax],
            "sum": result.axis_sums[ax],
            "strength_band": band,
            "strength_label": _STRENGTH_LABEL.get(band, ""),
        }

    # 효과 태그: pole별 user_facing_tags 합집합(순서 보존, 중복 제거).
    tag_map = instrument["routing"]["user_facing_tags"]
    effect_tags: list[str] = []
    for ax in instrument["scoring"]["order"]:
        for tag in tag_map.get(result.poles[ax], []):
            if tag not in effect_tags:
                effect_tags.append(tag)

    care = [_CARE_LINE[a] for a in routing["addons"] if a in _CARE_LINE][:4]

    # 슬롯 순서대로 평탄화 — 슬롯당 여러 개면 전부(§B-3-7: 1위 + 대안 2~3). v1 호출은
    # 슬롯당 1개만 넣으므로 기존 출력과 동일.
    products: list[dict] = []
    for slot in (slot_order or []):
        products.extend(products_by_slot.get(slot) or [])

    # 별명 아래 코칭 헤드라인 + 관리 방향 3줄(정밀 탭 전용 노출, internal_only 무시).
    # 점수 헤드라인 금지(M5) — headline은 텍스트 카피. 기능성 클레임 금지(카피 동결).
    rc = instrument["types"][code].get("result_copy", {})
    result_copy = {
        "headline": rc.get("headline", ""),
        "tips": list(rc.get("tips", [])),
    }

    return {
        "instrument_id": instrument["instrument"]["id"],
        "type_code": code,
        "nickname": instrument["types"][code]["nickname"],
        "result_copy": result_copy,
        "axes": axes_out,
        "routing": routing,
        "effect_tags": effect_tags,
        "care_directions": care,
        "products": products,
        "disclaimer": _DISCLAIMER,
        "confidence": confidence,
        "safety_gate": safety_gate,
        "estimate": estimate,
    }
