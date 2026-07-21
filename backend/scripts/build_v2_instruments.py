# -*- coding: utf-8 -*-
"""v2 instrument 2종 빌드(리커트 전환 핸드오프 §10-2). 재실행 가능(멱등).

- baumann_male_64_v2: docs/baumann_male_64_v2.json 기반
  ① types를 v1(라이브 별명·result_copy)로 병합 — v2 초안 별명은 리네이밍 이전 버전이라 폐기
  ② 문항 라운드로빈 인터리브(같은 축 연속 금지, 핸드오프 A-2)
  ③ 말미에 트러블 게이트 선지형 1문항(GATE_TROUBLE, 채점 미포함, F-7)
- quick_male_12_v2: 기존 12문항의 v2 — q3~q8 리커트 5점(§A-3 표), 나머지 선지형 유지.
  q9 w점수 재배치(1/2/4/5). types·user_facing_tags는 64 v1에서 복사(공통 별명·태그).

실행: backend/ 에서  .venv\\Scripts\\python.exe scripts\\build_v2_instruments.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]   # repo root
INSTR = ROOT / "backend" / "data" / "instruments"

GATE_QUESTION = {
    "id": "GATE_TROUBLE",
    "format": "categorical",
    "gate": True,
    "order": 65,
    "text": "지금 얼굴에 올라온 트러블은 어느 정도인가요?",
    "note": "안전 게이트 전용 — 채점 미포함(F-7). severe → 제품추천 차단 + 피부과 권유.",
    "options": [
        {"id": "none", "label": "없음 / 거의 없음"},
        {"id": "mild", "label": "좁쌀 몇 개 정도"},
        {"id": "severe", "label": "넓게 붉고 붓거나 곪고 아픔"},
    ],
}

SCALE_LABELS = {
    "1": "전혀 아니다", "2": "아닌 편이다", "3": "보통·애매하다",
    "4": "그런 편이다", "5": "정확히 그렇다",
}


def build_64_v2() -> dict:
    v2 = json.loads((ROOT / "docs" / "baumann_male_64_v2.json").read_text(encoding="utf-8"))
    v1 = json.loads((INSTR / "baumann_male_64.json").read_text(encoding="utf-8"))

    # ① 별명·결과카피는 라이브(v1) 우선 — 별명리네이밍 결과 보존. poles는 동일(검증).
    for code, t1 in v1["types"].items():
        t2 = v2["types"][code]
        assert t2["poles"] == t1["poles"], f"pole mismatch {code}"
        t2["nickname"] = t1["nickname"]
        if "result_copy" in t1:
            t2["result_copy"] = t1["result_copy"]

    # ② 라운드로빈 인터리브: OD_01,SR_01,PN_01,WT_01,OD_02,… (같은 축 2연속도 없음)
    by_axis: dict[str, list[dict]] = {"OD": [], "SR": [], "PN": [], "WT": []}
    for q in v2["questions"]:
        by_axis[q["axis"]].append(q)
    for qs in by_axis.values():
        qs.sort(key=lambda q: q["order"])
        assert len(qs) == 16
    interleaved = []
    for i in range(16):
        for ax in ("OD", "SR", "PN", "WT"):
            interleaved.append(by_axis[ax][i])
    # ③ 게이트 문항 말미 + 전역 order 재부여(표시용)
    interleaved.append(dict(GATE_QUESTION))
    for n, q in enumerate(interleaved, start=1):
        q["order"] = n
    v2["questions"] = interleaved
    v2["scoring"]["scale_labels"] = SCALE_LABELS
    # 엔진 계약 정규화: v2 초안은 order가 scoring.type_code.order에 중첩 — 엔진은 scoring.order를 본다.
    v2["scoring"].setdefault("order", v2["scoring"].get("type_code", {}).get("order", ["OD", "SR", "PN", "WT"]))
    return v2


# --- quick_male_12_v2 -------------------------------------------------------
# 선지형 라벨은 frontend/src/survey/baumannQuestions.ts 현행 카피와 1:1 (닫힌 집합 유지).
_L5 = "likert5"


def _lik(qid: str, axis, order: int, context: str, statement: str, a1: str, a5: str) -> dict:
    return {
        "id": qid, "axis": axis, "order": order, "format": _L5, "reverse": False,
        "context": context, "statement": statement, "anchors": {"1": a1, "5": a5},
    }


def build_quick_12_v2() -> dict:
    v1_64 = json.loads((INSTR / "baumann_male_64.json").read_text(encoding="utf-8"))
    questions = [
        {
            "id": "q1", "axis": "OD", "order": 1, "format": "categorical",
            "text": "주말에 세수하고 아무것도 안 바르면 얼굴 기름기가 어떤가요?",
            "options": [
                {"id": "whole_oily", "label": "전체적으로 번들거려요", "score": 4},
                {"id": "tzone_only", "label": "T존(이마·코)만 기름지고 볼·턱은 보통·건조해요", "score": 4},
                {"id": "neutral", "label": "별로 안 기름지고 보통이에요", "score": 3},
                {"id": "dry", "label": "전체적으로 당기고 푸석해요", "score": 1},
            ],
        },
        {
            "id": "q2", "order": 2, "format": "categorical",
            "text": "기름은 도는데 속은 당기거나 건조할 때가 있나요?",
            "options": [
                {"id": "yes", "label": "그래요"},
                {"id": "no", "label": "아니에요"},
                {"id": "unsure", "label": "잘 모르겠어요"},
            ],
        },
        _lik("q3", "SR", 3, "면도하고 나면", "화끈거리거나 뾰루지·붉은 점이 생긴다",
             "전혀 없다 (면도 안 하면 1 선택)", "거의 매번"),
        _lik("q4", "SR", 4, "열·매운 음식·술·긴장하면", "얼굴이 잘 붉어진다",
             "거의 없다", "매번 확 붉어진다"),
        _lik("q5", "SR", 5, "새 화장품이나 특정 향에", "따갑거나 가렵거나 트러블이 난다",
             "거의 없다", "자주 그런다"),
        _lik("q6", "SR", 6, "아토피·지루성·접촉성 피부염을", "겪었거나 지금도 관리 중이다",
             "없다", "있다·지금도 관리 중"),
        _lik("q7", "PN", 7, "여드름·상처 자국이", "거뭇하게 오래 남는다",
             "금방 없어진다", "몇 달씩 남는다"),
        _lik("q8", ["PN", "WT"], 8, "야외활동(운동·작업·군대 등)이", "많고 선크림은 잘 안 바른다",
             "실내 위주·잘 바른다", "많고 거의 안 바른다"),
        {
            "id": "q9", "axis": "WT", "order": 9, "format": "categorical",
            "text": "나이대가 어떻게 되나요?",
            "options": [
                {"id": "u20", "label": "20대 이하", "score": 1},
                {"id": "30s", "label": "30대", "score": 2},
                {"id": "40s", "label": "40대", "score": 4},
                {"id": "50p", "label": "50대+", "score": 5},
            ],
        },
        {
            "id": "q10", "order": 10, "format": "categorical", "gate": True,
            "text": "지금 얼굴에 올라온 트러블은 어느 정도인가요?",
            "options": [
                {"id": "none", "label": "없음 / 거의 없음"},
                {"id": "mild", "label": "좁쌀 몇 개 정도"},
                {"id": "severe", "label": "넓게 붉고 붓거나 곪고 아픔"},
            ],
        },
        {
            "id": "q11", "order": 11, "format": "categorical",
            "text": "면도는 주로 어떻게 하나요?",
            "options": [
                {"id": "electric", "label": "전기면도"},
                {"id": "wet", "label": "습식 날 면도"},
                {"id": "none", "label": "거의 안 함"},
            ],
        },
        {
            "id": "q12", "order": 12, "format": "categorical",
            "text": "선호하는 제품 제형은요?",
            "options": [
                {"id": "no_sticky", "label": "끈적이는 건 싫어요"},
                {"id": "any", "label": "상관없어요"},
                {"id": "rich", "label": "촉촉하고 리치한 게 좋아요"},
            ],
        },
    ]
    return {
        "instrument": {
            "id": "quick_male_12_v2", "version": "2.0.0", "locale": "ko-KR",
            "title": "그룸픽 간단 체크 12문항 v2 (q3~q8 리커트 5점)",
            "disclaimer": "자가 인지·관리 방향용. 의학적 진단 비대체.",
            "changelog": "v2: q3~q8 선지형→리커트 5점(상황 앵커 유지). q9 w점수 재배치(1/2/4/5). "
                         "채점: SR=q3..q6 합(4~20, ≥12→S) / PN=q7+q8(2~10, ≥6→P) / WT=q8+q9(2~10, ≥6→W) / OD=q1(기존 로직).",
        },
        "scoring": {
            "method": "axis_sum_likert_mixed",
            "order": ["OD", "SR", "PN", "WT"],
            "scale_labels": SCALE_LABELS,
            "reverse_rule": "reverse=true 문항 없음(12v2).",
        },
        "axes": {
            "OD": {"name": "유분 균형", "first_pole": "O", "second_pole": "D",
                   "first_label": "지성", "second_label": "건성", "midpoint": 2},
            "SR": {"name": "민감도", "first_pole": "S", "second_pole": "R",
                   "first_label": "민감", "second_label": "저항", "midpoint": 12},
            "PN": {"name": "색소", "first_pole": "P", "second_pole": "N",
                   "first_label": "색소", "second_label": "비색소", "midpoint": 6},
            "WT": {"name": "노화", "first_pole": "W", "second_pole": "T",
                   "first_label": "주름", "second_label": "탄력", "midpoint": 6},
        },
        # 별명·결과카피·효과태그는 64 v1과 공용(트랙 무관 동일 타입 언어).
        "routing": {"user_facing_tags": v1_64["routing"]["user_facing_tags"]},
        "types": v1_64["types"],
        "questions": questions,
    }


def main() -> None:
    out64 = INSTR / "baumann_male_64_v2.json"
    out12 = INSTR / "quick_male_12_v2.json"
    out64.write_text(json.dumps(build_64_v2(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    out12.write_text(json.dumps(build_quick_12_v2(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {out64}")
    print(f"wrote {out12}")


if __name__ == "__main__":
    main()
