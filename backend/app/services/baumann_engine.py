"""Config 기반 바우만 axis_sum 채점 — 결정론·순수(spec §3). ZERO network / ZERO LLM.

instrument JSON(questions[].axis + options[].score, axes[].first/second_pole + midpoint,
scoring.order)만으로 64·12 두 도구를 같은 메커니즘으로 채점한다. 채점 권위는 서버(B2/B3).
닫힌 집합 밖 코드는 ValueError — 자유 텍스트가 채점에 흘러들지 않게.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

# data/instruments/*.json (this file is app/services/).
_DIR = Path(__file__).resolve().parents[2] / "data" / "instruments"


@lru_cache(maxsize=None)
def load_instrument(instrument_id: str) -> dict:
    path = _DIR / f"{instrument_id}.json"
    if not path.exists():
        raise KeyError(f"unknown instrument: {instrument_id!r}")
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


def _question_index(instrument: dict) -> dict[str, dict]:
    return {q["id"]: q for q in instrument["questions"]}


def validate_answers(instrument: dict, answers: list[dict]) -> None:
    qidx = _question_index(instrument)
    seen: set[str] = set()
    for a in answers:
        qid, oid = a.get("question_id"), a.get("option_id")
        q = qidx.get(qid)
        if q is None:
            raise ValueError(f"unknown question_id: {qid!r}")
        if oid not in {o["id"] for o in q["options"]}:
            raise ValueError(f"unknown option_id: {qid}={oid!r}")
        seen.add(qid)
    missing = set(qidx) - seen
    if missing:
        raise ValueError(f"missing answers: {sorted(missing)}")
