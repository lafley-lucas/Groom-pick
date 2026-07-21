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


@dataclass(frozen=True)
class ScoreResult:
    axis_sums: dict
    poles: dict
    strengths: dict
    type_code: str


def _axes_of(question: dict) -> list[str]:
    ax = question["axis"]
    return ax if isinstance(ax, list) else [ax]


def _midpoint(axis_cfg: dict, scoring: dict) -> float:
    # 축별 midpoint 우선(12문항: 축별 문항수 다름), 없으면 instrument 전역(64: 40).
    mp = axis_cfg.get("midpoint", scoring.get("midpoint"))
    if mp is None:
        raise ValueError("no midpoint configured (axis_cfg nor scoring)")
    return mp


def _pole_for(axis_sum: int, axis_cfg: dict, scoring: dict) -> str:
    # pole_rule: axis_sum >= midpoint => first_pole, else second_pole.
    return axis_cfg["first_pole"] if axis_sum >= _midpoint(axis_cfg, scoring) else axis_cfg["second_pole"]


def _strength_band(axis_sum: int, scoring: dict) -> str:
    bands = scoring.get("strength_bands")
    if not bands:
        return ""
    for band_id, cfg in bands.items():
        lo, hi = cfg["sum_range"]
        if lo <= axis_sum <= hi:
            return band_id
    return ""


# --- v2 (리커트 5점 혼합) ----------------------------------------------------
# v1 score()는 동결(11664 패리티). v2는 value 기반 리커트 + categorical 혼합 계약.

_STRAIGHT_LINING_STDDEV = 0.5   # 리커트 raw 표준편차 미만이면 무성의 응답 신호
_SPEEDING_MIN_SEC = 90.0        # 이 시간 미만 완료 시 speeding (64문항급만)
_SPEEDING_MIN_LIKERT = 32       # 리커트 문항이 이 수 이상일 때만 speeding 체크


@dataclass(frozen=True)
class ScoreResultV2:
    axis_sums: dict
    poles: dict
    strengths: dict
    type_code: str
    quality_flags: tuple      # ("straight_lining", "speeding") 부분집합
    gate: str                 # gate=true 문항의 option_id, 없으면 "none"


def score_v2(instrument: dict, answers: list[dict], *,
             duration_sec: float | None = None) -> ScoreResultV2:
    """리커트 5점(value 1~5, reverse는 여기서 6-value 반전) + categorical(option_id) 혼합 채점.

    클라이언트는 raw만 보낸다(F-2 꼼수 금지) — 반전·합산·품질 판정 전부 서버.
    gate=true 문항(트러블 상태)은 채점 미포함, option_id를 gate로 노출(F-7).
    """
    qidx = _question_index(instrument)
    scoring = instrument["scoring"]
    axes = instrument["axes"]

    seen: dict[str, dict] = {}
    for a in answers:
        qid = a.get("question_id")
        if qid not in qidx:
            raise ValueError(f"unknown question_id: {qid!r}")
        seen[qid] = a
    missing = set(qidx) - set(seen)
    if missing:
        raise ValueError(f"missing answers: {sorted(missing)}")

    sums: dict[str, int] = {ax: 0 for ax in axes}
    raw_likert: list[int] = []
    gate = "none"
    for qid, a in seen.items():
        q = qidx[qid]
        if q.get("format") == "likert5":
            v = a.get("value")
            if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= 5:
                raise ValueError(f"likert value out of range: {qid}={v!r}")
            raw_likert.append(v)
            sc: int | None = 6 - v if q.get("reverse") else v
        else:
            oid = a.get("option_id")
            opts = {o["id"]: o for o in q.get("options", [])}
            if oid not in opts:
                raise ValueError(f"unknown option_id: {qid}={oid!r}")
            if q.get("gate"):
                gate = oid
            sc = opts[oid].get("score")
        if sc is None or not q.get("axis"):   # 비채점(게이트/프로필 문항) — 검증만
            continue
        for ax in _axes_of(q):
            if ax in sums:
                sums[ax] += sc

    poles = {ax: _pole_for(sums[ax], axes[ax], scoring) for ax in axes}
    strengths = {ax: _strength_band(sums[ax], scoring) for ax in axes}
    type_code = "".join(poles[ax] for ax in scoring["order"])

    flags: list[str] = []
    if len(raw_likert) >= 2:
        mean = sum(raw_likert) / len(raw_likert)
        variance = sum((x - mean) ** 2 for x in raw_likert) / len(raw_likert)
        if variance ** 0.5 < _STRAIGHT_LINING_STDDEV:
            flags.append("straight_lining")
    if (duration_sec is not None and len(raw_likert) >= _SPEEDING_MIN_LIKERT
            and duration_sec < _SPEEDING_MIN_SEC):
        flags.append("speeding")

    return ScoreResultV2(axis_sums=sums, poles=poles, strengths=strengths,
                         type_code=type_code, quality_flags=tuple(flags), gate=gate)


def score(instrument: dict, answers: list[dict]) -> ScoreResult:
    validate_answers(instrument, answers)
    qidx = _question_index(instrument)
    scoring = instrument["scoring"]
    axes = instrument["axes"]
    sums: dict[str, int] = {ax: 0 for ax in axes}
    for a in answers:
        q = qidx[a["question_id"]]
        opt = next(o for o in q["options"] if o["id"] == a["option_id"])
        sc = opt.get("score")
        if sc is None:  # 비채점 문항(12문항 q2/q10/q11/q12) — 검증만, 합산 제외
            continue
        for ax in _axes_of(q):
            if ax in sums:
                sums[ax] += sc
    poles = {ax: _pole_for(sums[ax], axes[ax], scoring) for ax in axes}
    strengths = {ax: _strength_band(sums[ax], scoring) for ax in axes}
    type_code = "".join(poles[ax] for ax in scoring["order"])
    return ScoreResult(axis_sums=sums, poles=poles, strengths=strengths, type_code=type_code)
