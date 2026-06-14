"""피부타입 자가 설문 — 결정론 판정 + 제형 가중치 (핸드오프 copy_skintype PART B).

진단 아님(#8): 문항은 관찰 가능한 사실("당기나? 번들거리나?")만 묻고, 타입은 여기서
계산한다. 결과 카피도 "~에 가까워"(단정 금지)가 계약. 판정은 B3 의사코드 1:1의
결정론 — 2차 LLM 금지(B2). 입력은 닫힌 집합 코드(Q1: A~D / Q2·Q3: A~C)만 받는다.

B5 제형 가중치: 타입은 별도 SKU 라인이 아니라 기존 T1/T2 정렬에 얹는 weight다
(SKU 증설 0). 카탈로그에 제형 컬럼이 없으므로 제품명 키워드 매칭(결정론)으로 본다 —
recommendation_rules.json 의 keyword_boosts 와 같은 패턴. 키워드는 (타입, 카탈로그
카테고리) 페어에만 작용한다(B5 표 그대로: dry=크림형 보습·순한 클렌저, oily=젤형
보습·약산성/오일컷 클렌저, combination=가벼운 제형 보습·약산성/순한 클렌저, 민감 flag=저자극 선크림만).
"""

from __future__ import annotations

# 데이터 필드 계약 (B3): users.skin_type_self_report / users.sensitive_flag 의 닫힌 집합.
SKIN_TYPES: tuple[str, ...] = ("dry", "oily", "combination", "normal")
SENSITIVE_FLAGS: tuple[str, ...] = ("none", "mild", "strong")

# 설문 보기 코드 (B2). 복합성은 Q1-B(T존 따로) 또는 수분부족지성(Q1=C+Q2=A)으로 분기(v2).
Q1_CODES: tuple[str, ...] = ("A", "B", "C", "D")
Q2_CODES: tuple[str, ...] = ("A", "B", "C")
Q3_CODES: tuple[str, ...] = ("A", "B", "C")

_SENSITIVE_BY_Q3 = {"A": "strong", "B": "mild", "C": "none"}


def judge_skin_type(q1: str, q2: str, q3: str) -> tuple[str, str]:
    """(Q1, Q2, Q3) 보기 코드 → (skin_type, sensitive_flag). B3 의사코드 그대로.

    수분부족지성(Q1=C 겉기름 + Q2=A 겨울당김)은 oily가 아니라 combination으로 분기한다
    (v2, B6 트리거 반영) — 단순 oily면 오일컷 클렌저로 더 벗겨내므로. 그 외 타이는 oily 우선.
    닫힌 집합 밖 코드는 ValueError — 자유 문자열이 판정·저장에 흘러들지 않게.
    """
    if q1 not in Q1_CODES or q2 not in Q2_CODES or q3 not in Q3_CODES:
        raise ValueError(f"unknown survey code: q1={q1!r} q2={q2!r} q3={q3!r}")

    combo = 2 if q1 == "B" else 0
    dry = (2 if q1 == "A" else 0) + (2 if q2 == "A" else 1 if q2 == "B" else 0)
    oily = (2 if q1 == "C" else 0) + (1 if q2 == "C" else 0)

    if combo >= 2:
        skin_type = "combination"
    elif oily >= 2 and dry >= 2:
        # 수분부족지성: 전체 번들(Q1=C)이면서 겨울에 늘 당김(Q2=A) — 겉기름·속당김이
        # 동시에 터지는 유일한 칸(C,A). 단순 oily면 오일컷 클렌저로 더 벗겨내므로 복합성으로.
        skin_type = "combination"
    elif oily >= dry and oily >= 2:
        skin_type = "oily"
    elif dry >= 2:
        skin_type = "dry"
    else:
        skin_type = "normal"

    return skin_type, _SENSITIVE_BY_Q3[q3]


# (타입, 카탈로그 카테고리) → 제품명 부스트 키워드 (B5 표 그대로 — 표 밖 페어는 무가중).
# 카테고리는 카탈로그 어휘(gentle_cleanser/moisturizer/sunscreen — main.py 별칭 변환 후).
_TYPE_CATEGORY_KEYWORDS: dict[tuple[str, str], tuple[str, ...]] = {
    # dry: 크림형 보습 ↑, 순한 클렌저.
    ("dry", "moisturizer"): ("크림", "수분", "모이스처", "밤"),
    ("dry", "gentle_cleanser"): ("순한", "저자극", "마일드"),
    # oily: 젤형 보습 ↑, 약산성/오일컷 클렌저.
    ("oily", "moisturizer"): ("젤", "플루이드", "로션", "워터"),
    ("oily", "gentle_cleanser"): ("약산성", "오일컷", "오일 컨트롤", "모공", "포어"),
    # combination: 가벼운 제형 보습 + 수분부족지성용 약산성·순한 클렌저.
    # 오일컷·모공·포어는 일부러 뺀다 — 속당김 피부를 더 벗겨내지 않게, 지성과 구별.
    ("combination", "moisturizer"): ("젤", "플루이드", "로션", "워터"),
    ("combination", "gentle_cleanser"): ("약산성", "순한", "저자극"),
}

# 민감 flag(mild|strong) → '선크림만' ↑ (B5 표 그대로: 무향·저자극·무기자차 + 민감 전용 표기).
# '마일드'는 일부러 뺀다 — T1 디폴트(닥터지 그린 '마일드' 업)에도 매칭돼 가중이 무효가 된다.
_SENSITIVE_SUNSCREEN_KEYWORDS: tuple[str, ...] = ("무향", "저자극", "무기자차", "민감")


def type_boost(name: str, category: str, skin_type: str, sensitive_flag: str) -> int:
    """제품 1개의 타입 가중치(0/1/2). 정렬 보조 입력일 뿐 — 점수·광고 아님(#5).

    +1: (skin_type, category) 키워드가 제품명에 있음. +1: 민감 flag가 있고 선크림
    카테고리에서 민감 키워드 매칭. 그 외 전부 0 — 기존 T1 큐레이션이 그대로 이긴다.
    """
    boost = 0
    keywords = _TYPE_CATEGORY_KEYWORDS.get((skin_type, category), ())
    if any(k in name for k in keywords):
        boost += 1
    if sensitive_flag in ("mild", "strong") and category == "sunscreen":
        if any(k in name for k in _SENSITIVE_SUNSCREEN_KEYWORDS):
            boost += 1
    return boost
