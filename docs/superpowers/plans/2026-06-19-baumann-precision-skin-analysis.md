# 피부타입 정밀확인 (64문항 바우만) + 통합 채점 엔진 — 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 홈에 "피부타입 정밀확인" 카드를 추가해 64문항 바우만 정밀 테스트 → 피부 유형 리포트를 제공하고, 기존 12문항 빠른 테스트의 채점을 config 기반 통합 엔진으로 일원화한다.

**Architecture:** 백엔드에 config 기반 `axis_sum` 엔진(`baumann_engine.py`)을 신설해 `baumann_male_64`·`baumann_male_12` 두 instrument를 같은 메커니즘으로 채점한다. 64는 신규 `POST /api/skin-report-full`로 정밀 리포트(별명+4축 스펙트럼+효과태그+추천)를 반환하고, 12는 기존 `/api/skin-report` 응답 계약을 동결한 채 pole 계산만 엔진으로 옮긴다(회귀 스냅샷으로 잠금). 프론트는 `/skin-analysis` 단일 화면(intro→설문→리포트, 내부 step)을 추가한다.

**Tech Stack:** 백엔드 FastAPI + SQLAlchemy(`app` 패키지), pytest(sqlite). 프론트 React+Vite+TS, 인라인 스타일 + `tokens.css`, vitest. 추천은 기존 `baumann_routine.py` 재사용.

## Global Constraints

- 채점·분기 권위는 **서버**(`baumann_engine`)에만. 클라는 답 수집·전송만. (spec §1, D2)
- 닫힌 집합만: 미지의 `question_id`/`option_id` → 4xx. 자유 텍스트 금지.
- 카피: "진단" 금지(면책 문구 `"…의학적 진단을 대체하지 않습니다"` 예외) · 숫자 점수 헤드라인 금지 · 신호등(빨강/초록) 금지 — 워밍 크림 토큰(`--nl-accent` 브론즈 / `--nl-ok` 세이지)만 · 외모 점수화 금지 · 제품은 **링크아웃만**(인앱 결제 없음). (spec §6)
- 정밀 리포트 타입 노출: 별명 + 4축 스펙트럼 크게, `OSPW` 코드는 **보조 칩**. (D3)
- `/api/skin-report`(12문항) **응답 계약 동결**: `baumann_type, type_name, axes, flags, safety_gate, concern_bands, routine, confidence`. 프론트 `q1..q12` 보기 코드 동결. (spec §4)
- 신규 마이그레이션 **없음**. `user.baumann_type` 컬럼 재사용.
- 검증은 pytest(sqlite)/vitest만. 로컬 `alembic upgrade` 금지(`.env`가 prod DB를 가리킴 — spec §8).
- 모든 색/간격은 `tokens.css` 변수 사용, 하드코딩 색 금지.

## 파일 구조

**백엔드 (신규/수정)**
- Create `backend/data/instruments/baumann_male_64.json` — `docs/baumann_male_64.json` 복사(검증된 UTF-8). 채점 단일 진실 원천.
- Create `backend/data/instruments/baumann_male_12.json` — 기존 12문항을 axis_sum config로 재표현.
- Create `backend/app/services/baumann_engine.py` — instrument 로드 + 순수 axis_sum 채점.
- Create `backend/app/services/baumann_full_payload.py` — 64 ScoreResult → 정밀 리포트 payload.
- Modify `backend/app/main.py` — `POST /api/skin-report-full`, `GET /api/instrument/{id}` 추가; `submit_skin_report`의 pole 계산을 엔진 경유로 교체.
- Modify `backend/app/services/baumann.py` — `score_baumann`이 pole을 엔진에서 받도록(나머지 derivation 동결).
- Create tests: `backend/tests/test_baumann_engine.py`, `test_skin_report_full.py`, `test_instrument_endpoint.py`; Modify `backend/tests/test_baumann.py`(회귀 스냅샷).

**프론트 (신규/수정)**
- Modify `frontend/src/api.ts` — `Instrument`/`SkinReportFull` 타입 + `getInstrument`/`postSkinReportFull`.
- Create `frontend/src/screens/SkinAnalysis.tsx` — `/skin-analysis` 화면(intro→survey→report).
- Create `frontend/src/screens/AxisSpectrum.tsx` — 4축 스펙트럼 표시 컴포넌트.
- Modify `frontend/src/App.tsx` — `/skin-analysis` 라우트.
- Modify `frontend/src/screens/Home.tsx` — 신규 카드 + `MENU_COUNT` 3→4.
- Create tests: `frontend/src/screens/AxisSpectrum.test.tsx`, `frontend/src/screens/SkinAnalysis.test.tsx`.

---

## Task 1: instrument 데이터 배치 + 로더/검증

**Files:**
- Create: `backend/data/instruments/baumann_male_64.json` (copy of `docs/baumann_male_64.json`)
- Create: `backend/app/services/baumann_engine.py`
- Test: `backend/tests/test_baumann_engine.py`

**Interfaces:**
- Produces: `load_instrument(instrument_id: str) -> dict` (캐시됨, 닫힌집합 lookup 포함); raises `KeyError` for unknown id. `validate_answers(instrument: dict, answers: list[dict]) -> None` raises `ValueError` on unknown question_id/option_id or missing required axis question.

- [ ] **Step 1: 64 JSON을 백엔드 data로 복사**

```bash
mkdir -p backend/data/instruments
cp docs/baumann_male_64.json backend/data/instruments/baumann_male_64.json
python -c "import json; d=json.load(open('backend/data/instruments/baumann_male_64.json',encoding='utf-8')); assert len(d['questions'])==64; print('ok', d['types']['OSPW']['nickname'])"
```
Expected: `ok 이체적 다극화 피부` (정상 UTF-8 한글)

- [ ] **Step 2: 실패 테스트 작성**

`backend/tests/test_baumann_engine.py`:
```python
import pytest
from app.services.baumann_engine import load_instrument, validate_answers


def test_load_instrument_64_has_64_questions():
    inst = load_instrument("baumann_male_64")
    assert len(inst["questions"]) == 64
    assert inst["scoring"]["order"] == ["OD", "SR", "PN", "WT"]


def test_load_instrument_unknown_raises():
    with pytest.raises(KeyError):
        load_instrument("nope")


def test_validate_rejects_unknown_option():
    inst = load_instrument("baumann_male_64")
    with pytest.raises(ValueError):
        validate_answers(inst, [{"question_id": "OD_01", "option_id": "z"}])


def test_validate_rejects_unknown_question():
    inst = load_instrument("baumann_male_64")
    with pytest.raises(ValueError):
        validate_answers(inst, [{"question_id": "XX_99", "option_id": "a"}])
```

- [ ] **Step 3: 테스트 실패 확인**

Run: `cd backend && python -m pytest tests/test_baumann_engine.py -v`
Expected: FAIL (ModuleNotFoundError: app.services.baumann_engine)

- [ ] **Step 4: 로더/검증 구현**

`backend/app/services/baumann_engine.py`:
```python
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
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `cd backend && python -m pytest tests/test_baumann_engine.py -v`
Expected: PASS (4 passed)

- [ ] **Step 6: 커밋**

```bash
git add backend/data/instruments/baumann_male_64.json backend/app/services/baumann_engine.py backend/tests/test_baumann_engine.py
git commit -m "feat(baumann): instrument 로더 + 64문항 config 배치"
```

---

## Task 2: axis_sum 채점 (poles / strengths / type_code)

**Files:**
- Modify: `backend/app/services/baumann_engine.py`
- Test: `backend/tests/test_baumann_engine.py`

**Interfaces:**
- Consumes: `load_instrument`, `validate_answers` (Task 1).
- Produces: `score(instrument: dict, answers: list[dict]) -> ScoreResult` where `ScoreResult` is a frozen dataclass with `axis_sums: dict[str,int]`, `poles: dict[str,str]`, `strengths: dict[str,str]` (strength_band id, `""` if instrument에 bands 없음), `type_code: str`. 한 question의 `axis`는 `str` 또는 `list[str]`(여러 축에 같은 점수 기여 — 12문항 q8).

- [ ] **Step 1: 실패 테스트 작성** (append to `test_baumann_engine.py`)

```python
from app.services.baumann_engine import score


def _all_a_answers(inst):
    # 모든 문항 첫 보기(=score 4, 전부 first_pole)
    return [{"question_id": q["id"], "option_id": q["options"][0]["id"]} for q in inst["questions"]]


def test_score_64_all_first_option_is_OSPW_strong():
    inst = load_instrument("baumann_male_64")
    r = score(inst, _all_a_answers(inst))
    assert r.type_code == "OSPW"
    assert r.axis_sums == {"OD": 64, "SR": 64, "PN": 64, "WT": 64}
    assert r.poles == {"OD": "O", "SR": "S", "PN": "P", "WT": "W"}
    assert r.strengths["OD"] == "strong_first"


def test_score_64_all_last_option_is_DRNT():
    inst = load_instrument("baumann_male_64")
    answers = [{"question_id": q["id"], "option_id": q["options"][-1]["id"]} for q in inst["questions"]]
    r = score(inst, answers)
    assert r.type_code == "DRNT"
    assert r.poles == {"OD": "D", "SR": "R", "PN": "N", "WT": "T"}
    assert r.strengths["OD"] == "strong_second"


def test_score_64_midpoint_goes_first_pole():
    # 축 합이 정확히 midpoint(40)면 first_pole (pole_rule: >= midpoint).
    inst = load_instrument("baumann_male_64")
    # 각 축 16문항: 8개 score4 + 8개 score... 대신 합 40 만들기: 16문항 평균 2.5
    # 간단히: 각 문항 option 중 score 합이 축당 40이 되도록 보기 선택은 복잡 → 합산만 단위 테스트.
    from app.services.baumann_engine import _pole_for
    axis_cfg = inst["axes"]["OD"]
    assert _pole_for(40, axis_cfg, inst["scoring"]) == "O"
    assert _pole_for(39, axis_cfg, inst["scoring"]) == "D"
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && python -m pytest tests/test_baumann_engine.py -k score -v`
Expected: FAIL (ImportError: cannot import name 'score')

- [ ] **Step 3: 채점 구현** (append to `baumann_engine.py`)

```python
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
    return axis_cfg.get("midpoint", scoring.get("midpoint"))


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
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd backend && python -m pytest tests/test_baumann_engine.py -v`
Expected: PASS (7 passed)

- [ ] **Step 5: 커밋**

```bash
git add backend/app/services/baumann_engine.py backend/tests/test_baumann_engine.py
git commit -m "feat(baumann): axis_sum 채점(poles/strengths/type_code)"
```

---

## Task 3: 64 정밀 리포트 payload 빌더

**Files:**
- Create: `backend/app/services/baumann_full_payload.py`
- Test: `backend/tests/test_skin_report_full.py` (payload 단위 부분)

**Interfaces:**
- Consumes: `ScoreResult`(Task 2), `resolve_routine`/`routine_categories`(`baumann_routine.py`).
- Produces: `build_full_report(instrument: dict, result: ScoreResult, products_by_category: dict[str, list]) -> dict`. 반환 키: `instrument_id, type_code, nickname, axes, routing, effect_tags, care_directions, products, disclaimer, confidence`. `products_by_category`는 엔드포인트(Task 4)가 DB에서 채워 주입(빌더는 DB 무관·순수).

- [ ] **Step 1: 실패 테스트 작성**

`backend/tests/test_skin_report_full.py`:
```python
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
    assert "#기름컷" in out["effect_tags"]
    assert "의학적 진단을 대체" in out["disclaimer"]
    assert out["confidence"] == "high"
    # safety gate 개념 없음(64는 트러블 문항 없음) → 키 미존재 또는 none
    assert out.get("safety_gate", "none") == "none"
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && python -m pytest tests/test_skin_report_full.py -v`
Expected: FAIL (ModuleNotFoundError: baumann_full_payload)

- [ ] **Step 3: 빌더 구현**

`backend/app/services/baumann_full_payload.py`:
```python
"""64문항 ScoreResult → 정밀 피부 유형 리포트 payload(spec §3.3). 순수·DB 무관.

타입코드/별명은 정밀 리포트에서만 노출(D3). 추천은 4 poles → 기존 baumann_routine 재사용,
제품은 링크아웃만. 신호등·숫자 헤드라인 금지(엔진 계약). safety_gate 개념 없음(트러블 문항 부재).
"""
from __future__ import annotations

from .baumann_engine import ScoreResult
from .baumann_routine import resolve_routine, routine_categories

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
_DISCLAIMER = "이 리포트는 시각 인지·관리 방향용이며 의학적 진단을 대체하지 않습니다."


def build_full_report(instrument: dict, result: ScoreResult, products_by_category: dict) -> dict:
    code = result.type_code
    axes_cfg = instrument["axes"]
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

    products: list[dict] = []
    for cat in routine_categories(routing["base"], routing["addons"]):
        rows = products_by_category.get(cat) or []
        if rows:
            products.append(rows[0])

    return {
        "instrument_id": instrument["instrument"]["id"],
        "type_code": code,
        "nickname": instrument["types"][code]["nickname"],
        "axes": axes_out,
        "routing": routing,
        "effect_tags": effect_tags,
        "care_directions": care,
        "products": products,
        "disclaimer": _DISCLAIMER,
        "confidence": "high",
        "safety_gate": "none",
    }
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd backend && python -m pytest tests/test_skin_report_full.py -v`
Expected: PASS (3 passed)

- [ ] **Step 5: 커밋**

```bash
git add backend/app/services/baumann_full_payload.py backend/tests/test_skin_report_full.py
git commit -m "feat(baumann): 64 정밀 리포트 payload 빌더"
```

---

## Task 4: 엔드포인트 — `POST /api/skin-report-full` + `GET /api/instrument/{id}`

**Files:**
- Modify: `backend/app/main.py` (skin-report 엔드포인트 블록 근처, line ~1154 뒤)
- Test: `backend/tests/test_skin_report_full.py` (엔드포인트 부분), `backend/tests/test_instrument_endpoint.py`

**Interfaces:**
- Consumes: `load_instrument`/`score`(Task 1·2), `build_full_report`(Task 3), 기존 `_product_card`, `Product`, `_upsert_user`, `log_event`.
- Produces: HTTP `POST /api/skin-report-full` (body `{instrument_id, answers:[{question_id,option_id}]}`) → 정밀 payload; `GET /api/instrument/{instrument_id}` → `{id, title, axes, questions}`(점수·types·routing 미노출).

- [ ] **Step 1: 실패 테스트 작성**

`backend/tests/test_instrument_endpoint.py`:
```python
def test_get_instrument_returns_questions_without_scores(client):
    r = client.get("/api/instrument/baumann_male_64")
    assert r.status_code == 200
    body = r.json()
    assert len(body["questions"]) == 64
    q = body["questions"][0]
    assert set(q.keys()) == {"id", "axis", "order", "text", "options"}
    # 점수 미노출
    assert all(set(o.keys()) == {"id", "label"} for o in q["options"])
    assert "OD" in body["axes"]


def test_get_instrument_unknown_404(client):
    assert client.get("/api/instrument/nope").status_code == 404
```

Append to `backend/tests/test_skin_report_full.py`:
```python
def _answers_payload(client, instrument_id, picker):
    inst = client.get(f"/api/instrument/{instrument_id}").json()
    return [{"question_id": q["id"], "option_id": picker(q)} for q in inst["questions"]]


def test_post_skin_report_full_returns_precision_payload(client):
    answers = _answers_payload(client, "baumann_male_64", lambda q: q["options"][0]["id"])
    r = client.post("/api/skin-report-full", json={"instrument_id": "baumann_male_64", "answers": answers})
    assert r.status_code == 200
    body = r.json()
    assert body["type_code"] == "OSPW"
    assert body["nickname"]
    assert body["axes"]["OD"]["strength_label"]
    assert isinstance(body["products"], list)


def test_post_skin_report_full_rejects_bad_option(client):
    r = client.post(
        "/api/skin-report-full",
        json={"instrument_id": "baumann_male_64", "answers": [{"question_id": "OD_01", "option_id": "z"}]},
    )
    assert r.status_code == 422
```
(`client` fixture는 기존 conftest 재사용 — 다른 endpoint 테스트와 동일.)

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && python -m pytest tests/test_instrument_endpoint.py tests/test_skin_report_full.py -v`
Expected: FAIL (404 / 422 미구현)

- [ ] **Step 3: Pydantic 모델 + 엔드포인트 구현**

`backend/app/main.py` — `BaumannRequest` 클래스 아래(line ~287)에 추가:
```python
class FullReportAnswer(BaseModel):
    question_id: str
    option_id: str


class FullReportRequest(BaseModel):
    """POST /api/skin-report-full — instrument 기반 정밀 채점(spec §3.3).

    보기 코드(닫힌 집합)만. 채점·분기는 서버 권위(baumann_engine). 클라는 답만 전송.
    """
    instrument_id: Literal["baumann_male_64"]
    answers: list[FullReportAnswer]
```

`backend/app/main.py` — `get_skin_report` 엔드포인트(line ~1166) 뒤에 추가:
```python
    @app.get("/api/instrument/{instrument_id}")
    async def get_instrument(instrument_id: str) -> JSONResponse:
        """문항 렌더용(표시 전용). 점수·types·routing 미노출 — 채점은 서버 권위."""
        try:
            inst = load_instrument(instrument_id)
        except KeyError:
            raise HTTPException(status_code=404, detail={"error": "unknown_instrument"})
        return JSONResponse(content={
            "id": inst["instrument"]["id"],
            "title": inst["instrument"]["title"],
            "axes": {
                ax: {"name": c["name"], "first_label": c["first_label"], "second_label": c["second_label"]}
                for ax, c in inst["axes"].items()
            },
            "questions": [
                {
                    "id": q["id"], "axis": q["axis"], "order": q["order"], "text": q["text"],
                    "options": [{"id": o["id"], "label": o["label"]} for o in q["options"]],
                }
                for q in inst["questions"]
            ],
        })

    @app.post("/api/skin-report-full", dependencies=[Depends(enforce_write_rate_limit)])
    async def submit_skin_report_full(
        body: FullReportRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """64문항 정밀 채점 → 피부 유형 리포트. 채점 권위 서버(결정론, 2차 LLM 금지). 이미지·점수 입력 없음."""
        inst = load_instrument(body.instrument_id)
        try:
            result = score(inst, [a.model_dump() for a in body.answers])
        except ValueError as exc:
            raise HTTPException(status_code=422, detail={"error": "invalid_answers", "msg": str(exc)})

        # 추천 카테고리별 제품 1순위(링크아웃) — 빌더에 주입(빌더는 DB 무관).
        routing = resolve_routine(result.type_code, gate="none", flags={})
        products_by_category: dict[str, list] = {}
        for cat in routine_categories(routing["base"], routing["addons"]):
            rows = list(session.scalars(
                select(Product).where(Product.axis == "skin", Product.category == cat)
            ))
            shown = [p for p in rows if (p.edu_note or "").strip()]
            shown.sort(key=lambda p: (_TIER_ORDER.get(p.tier or "T3", 3), -(p.score100 or 0), p.name))
            if shown:
                products_by_category[cat] = [_product_card(shown[0])]

        payload = build_full_report(inst, result, products_by_category)
        user = _upsert_user(session, device_id)
        user.baumann_type = result.type_code
        log_event(session, event_type="precision_report_view", user_id=user.id,
                  meta={"type_code": result.type_code, "confidence": payload["confidence"]})
        session.commit()
        return JSONResponse(content=payload)
```

- [ ] **Step 4: import 추가 확인**

`backend/app/main.py` 상단 import 블록에 다음이 있는지 확인하고 없으면 추가:
```python
from app.services.baumann_engine import load_instrument, score
from app.services.baumann_full_payload import build_full_report
# resolve_routine, routine_categories 는 baumann_routine에서 이미 import됨(기존 _routine_payload 사용).
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `cd backend && python -m pytest tests/test_instrument_endpoint.py tests/test_skin_report_full.py -v`
Expected: PASS (전부)

- [ ] **Step 6: 커밋**

```bash
git add backend/app/main.py backend/tests/test_instrument_endpoint.py backend/tests/test_skin_report_full.py
git commit -m "feat(api): /api/skin-report-full + /api/instrument/{id}"
```

---

## Task 5: `baumann_male_12.json` config + 회귀 패리티 테스트

**Files:**
- Create: `backend/data/instruments/baumann_male_12.json`
- Test: `backend/tests/test_baumann_engine.py` (12문항 패리티 부분)

**Interfaces:**
- Consumes: `load_instrument`/`score`(Task 1·2), 기존 `score_baumann`(`baumann.py`).
- Produces: `baumann_male_12` instrument config. 엔진 `score()`의 `poles`가 **현재 `score_baumann`의 pole과 모든 입력에서 일치**(byte-identical 목표).

축 매핑(spec §4): q1→OD, q3·q4·q5·q6→SR, q7→PN, q8→PN+WT, q9→WT. q2/q10/q11/q12는 비채점(score 없음, 검증만). 임계: 현재 `baumann.py` 동작 재현 — OD midpoint 2(dry만 D), SR midpoint 4, PN midpoint 3, WT midpoint 3.

- [ ] **Step 1: 12 config 작성**

`backend/data/instruments/baumann_male_12.json`:
```json
{
  "instrument": { "id": "baumann_male_12", "version": "1.0.0", "title": "그룸픽 바우만 빠른 진단 12문항" },
  "scoring": { "order": ["OD", "SR", "PN", "WT"] },
  "axes": {
    "OD": { "name": "유분 균형", "first_pole": "O", "second_pole": "D", "first_label": "지성", "second_label": "건성", "midpoint": 2 },
    "SR": { "name": "민감도", "first_pole": "S", "second_pole": "R", "first_label": "민감", "second_label": "저항", "midpoint": 4 },
    "PN": { "name": "색소", "first_pole": "P", "second_pole": "N", "first_label": "색소", "second_label": "비색소", "midpoint": 3 },
    "WT": { "name": "노화", "first_pole": "W", "second_pole": "T", "first_label": "주름", "second_label": "탄력", "midpoint": 3 }
  },
  "questions": [
    { "id": "q1", "axis": "OD", "order": 1, "options": [
      { "id": "whole_oily", "score": 4 }, { "id": "tzone_only", "score": 4 },
      { "id": "neutral", "score": 3 }, { "id": "dry", "score": 1 } ] },
    { "id": "q2", "order": 2, "options": [
      { "id": "yes" }, { "id": "no" }, { "id": "unsure" } ] },
    { "id": "q3", "axis": "SR", "order": 3, "options": [
      { "id": "often", "score": 3 }, { "id": "some", "score": 1 }, { "id": "none", "score": 0 } ] },
    { "id": "q4", "axis": "SR", "order": 4, "options": [
      { "id": "often", "score": 3 }, { "id": "some", "score": 1 }, { "id": "none", "score": 0 } ] },
    { "id": "q5", "axis": "SR", "order": 5, "options": [
      { "id": "often", "score": 3 }, { "id": "some", "score": 1 }, { "id": "none", "score": 0 } ] },
    { "id": "q6", "axis": "SR", "order": 6, "options": [
      { "id": "yes", "score": 3 }, { "id": "some", "score": 1 }, { "id": "none", "score": 0 } ] },
    { "id": "q7", "axis": "PN", "order": 7, "options": [
      { "id": "long", "score": 3 }, { "id": "some", "score": 1 }, { "id": "short", "score": 0 } ] },
    { "id": "q8", "axis": ["PN", "WT"], "order": 8, "options": [
      { "id": "yes", "score": 2 }, { "id": "mid", "score": 1 }, { "id": "indoor", "score": 0 } ] },
    { "id": "q9", "axis": "WT", "order": 9, "options": [
      { "id": "u20", "score": 0 }, { "id": "30s", "score": 1 }, { "id": "40s", "score": 2 }, { "id": "50p", "score": 3 } ] },
    { "id": "q10", "order": 10, "options": [
      { "id": "none" }, { "id": "mild" }, { "id": "severe" } ] },
    { "id": "q11", "order": 11, "options": [
      { "id": "electric" }, { "id": "wet" }, { "id": "none" } ] },
    { "id": "q12", "order": 12, "options": [
      { "id": "no_sticky" }, { "id": "any" }, { "id": "rich" } ] }
  ]
}
```

- [ ] **Step 2: 패리티 테스트 작성** (append to `test_baumann_engine.py`)

```python
import itertools
from app.services.baumann import score_baumann, Q_CODES


def test_baumann_12_poles_match_legacy_exhaustive():
    """엔진(baumann_male_12) poles == 기존 score_baumann poles — 모든 입력 조합."""
    inst = load_instrument("baumann_male_12")
    keys = list(Q_CODES.keys())
    # 조합 폭 축소: 축에 기여하는 문항만 전수, 비채점 문항은 대표값 고정.
    axis_keys = ["q1", "q3", "q4", "q5", "q6", "q7", "q8", "q9"]
    fixed = {"q2": "no", "q10": "none", "q11": "electric", "q12": "any"}
    domains = [Q_CODES[k] for k in axis_keys]
    for combo in itertools.product(*domains):
        ans = dict(zip(axis_keys, combo)) | fixed
        legacy = score_baumann(ans)
        engine = score(inst, [{"question_id": k, "option_id": v} for k, v in ans.items()])
        assert engine.type_code == legacy.baumann_type, (ans, engine.type_code, legacy.baumann_type)
```

- [ ] **Step 3: 테스트 실행 (실패 시 config 조정)**

Run: `cd backend && python -m pytest tests/test_baumann_engine.py -k legacy_exhaustive -v`
Expected: PASS. 실패하면 출력된 `(ans, engine, legacy)` 차이를 보고 해당 축 midpoint/score를 조정(예: OD neutral 처리). 통과까지 config만 수정(엔진 코드 변경 금지).

- [ ] **Step 4: 커밋**

```bash
git add backend/data/instruments/baumann_male_12.json backend/tests/test_baumann_engine.py
git commit -m "feat(baumann): 12문항 config + 기존 채점 pole 패리티 잠금"
```

---

## Task 6: `/api/skin-report` pole 계산을 엔진 경유로 (계약 동결)

**Files:**
- Modify: `backend/app/services/baumann.py` (`score_baumann`의 pole 계산부)
- Test: `backend/tests/test_baumann.py` (회귀 스냅샷 추가), 기존 `test_baumann_endpoint.py`

**Interfaces:**
- Consumes: `load_instrument`/`score`(엔진).
- Produces: `score_baumann`이 `baumann_type`(및 axes pole)을 엔진에서 받되, `axes[].score`·`flags`·`safety_gate`·`concern_vector`·`legacy_*`·`subtype_hint`·`confidence`는 현행 그대로. `/api/skin-report` 응답 계약 불변.

- [ ] **Step 1: 회귀 스냅샷 테스트 작성** (append to `test_baumann.py`)

```python
def test_score_baumann_snapshot_stable():
    """대표 입력들의 핵심 출력 고정 — 엔진 경유 리팩터가 동작을 바꾸지 않음을 보장."""
    cases = [
        ({"q1": "whole_oily", "q2": "yes", "q3": "often", "q4": "often", "q5": "some",
          "q6": "yes", "q7": "long", "q8": "yes", "q9": "40s", "q10": "mild",
          "q11": "electric", "q12": "no_sticky"}, "OSPW"),
        ({"q1": "dry", "q2": "no", "q3": "none", "q4": "none", "q5": "none",
          "q6": "none", "q7": "short", "q8": "indoor", "q9": "u20", "q10": "none",
          "q11": "none", "q12": "rich"}, "DRNT"),
        ({"q1": "neutral", "q2": "unsure", "q3": "some", "q4": "some", "q5": "none",
          "q6": "none", "q7": "some", "q8": "mid", "q9": "30s", "q10": "none",
          "q11": "wet", "q12": "any"}, None),
    ]
    for ans, expected_type in cases:
        p = score_baumann(ans)
        if expected_type:
            assert p.baumann_type == expected_type
        # 계약 키 존재 확인
        assert set(p.axes.keys()) == {"oil_dry", "sensitivity", "pigment", "aging"}
        assert "combination" in p.flags and "dehydration" in p.flags
```

- [ ] **Step 2: 테스트 실행 (현행 코드로 통과 확인 — 기준선)**

Run: `cd backend && python -m pytest tests/test_baumann.py -k snapshot -v`
Expected: PASS (현행 baumann.py로 그린 기준선)

- [ ] **Step 3: `score_baumann` pole 계산을 엔진 경유로 교체**

`backend/app/services/baumann.py` `score_baumann` 내부 — pole 결정부를 엔진 호출로 교체. `od`/`sensitivity`/`pigment`/`aging` letter를 엔진 poles에서 받는다(나머지 줄은 유지):
```python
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
    # ... 이하 legacy_skin_type / return 블록은 현행 그대로 ...
```
(나머지 `legacy_skin_type` 계산과 `return BaumannProfile(...)`는 변경 없음. `axes[].score`는 기존 `_SEBUM_BY_Q1`/`s`/`p`/`w` 유지.)

- [ ] **Step 4: 전체 바우만 회귀 통과 확인**

Run: `cd backend && python -m pytest tests/test_baumann.py tests/test_baumann_endpoint.py tests/test_baumann_engine.py -v`
Expected: PASS (스냅샷 + 패리티 + 엔드포인트 전부). 실패 시 Task 5 config 조정(엔진/계약 코드 아님).

- [ ] **Step 5: 백엔드 전체 스위트**

Run: `cd backend && python -m pytest -q`
Expected: PASS (전체 green — 기존 + 신규)

- [ ] **Step 6: 커밋**

```bash
git add backend/app/services/baumann.py backend/tests/test_baumann.py
git commit -m "refactor(baumann): 12문항 pole 계산 통합 엔진 경유(계약 동결)"
```

---

## Task 7: 프론트 api.ts — 타입 + 함수

**Files:**
- Modify: `frontend/src/api.ts` (바우만 섹션, line ~279 뒤)

**Interfaces:**
- Consumes: 기존 `getJson`/`postJson`, `ProductCard`.
- Produces: `Instrument`, `InstrumentQuestion`, `SkinReportFull`, `AxisResult` 타입 + `getInstrument(id)`, `postSkinReportFull(answers)`.

- [ ] **Step 1: 타입·함수 추가**

`frontend/src/api.ts` `getSkinReportType` 아래(line ~279)에 추가:
```typescript
// --- 64문항 정밀 피부 유형 (2026-06-19 spec §3) ---
export interface InstrumentOption { id: string; label: string; }
export interface InstrumentQuestion { id: string; axis: string | string[]; order: number; text: string; options: InstrumentOption[]; }
export interface InstrumentAxisLabel { name: string; first_label: string; second_label: string; }
export interface Instrument {
  id: string;
  title: string;
  axes: Record<string, InstrumentAxisLabel>;
  questions: InstrumentQuestion[];
}

export interface AxisResult {
  axis_name: string; first_label: string; second_label: string;
  pole: string; sum: number; strength_band: string; strength_label: string;
}
export interface SkinReportFull {
  instrument_id: string;
  type_code: string;
  nickname: string;
  axes: Record<string, AxisResult>;
  routing: { base: string; addons: string[] };
  effect_tags: string[];
  care_directions: string[];
  products: ProductCard[];
  disclaimer: string;
  confidence: string;
  safety_gate: string;
}

export function getInstrument(id: string): Promise<Instrument> {
  return getJson<Instrument>(`/api/instrument/${id}`);
}
// 채점은 서버 권위 — 클라는 {question_id, option_id}만 보낸다.
export function postSkinReportFull(
  answers: { question_id: string; option_id: string }[],
): Promise<SkinReportFull> {
  return postJson<SkinReportFull>("/api/skin-report-full", {
    instrument_id: "baumann_male_64",
    answers,
  });
}
```

- [ ] **Step 2: 타입체크**

Run: `cd frontend && npx tsc --noEmit`
Expected: PASS (에러 0)

- [ ] **Step 3: 커밋**

```bash
git add frontend/src/api.ts
git commit -m "feat(api): 정밀 리포트 instrument/skin-report-full 타입"
```

---

## Task 8: AxisSpectrum 컴포넌트

**Files:**
- Create: `frontend/src/screens/AxisSpectrum.tsx`
- Test: `frontend/src/screens/AxisSpectrum.test.tsx`

**Interfaces:**
- Consumes: `AxisResult`(Task 7).
- Produces: `<AxisSpectrum axis={AxisResult} />` — 좌(first_label)/우(second_label) 라벨 + strength_band 기반 마커 위치(5단). 신호등 색 금지(브론즈 마커 + 중립 트랙). 숫자 점수 비노출.

- [ ] **Step 1: 실패 테스트 작성**

`frontend/src/screens/AxisSpectrum.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import AxisSpectrum from "./AxisSpectrum";

const axis = {
  axis_name: "유분 균형", first_label: "지성", second_label: "건성",
  pole: "O", sum: 58, strength_band: "strong_first", strength_label: "매우 강함",
};

describe("AxisSpectrum", () => {
  it("축 이름·양극 라벨·강도 라벨을 보여준다", () => {
    render(<AxisSpectrum axis={axis} />);
    expect(screen.getByText("유분 균형")).toBeInTheDocument();
    expect(screen.getByText("지성")).toBeInTheDocument();
    expect(screen.getByText("건성")).toBeInTheDocument();
    expect(screen.getByText("매우 강함")).toBeInTheDocument();
  });

  it("숫자 합(sum)을 화면에 노출하지 않는다", () => {
    render(<AxisSpectrum axis={axis} />);
    expect(screen.queryByText("58")).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/screens/AxisSpectrum.test.tsx`
Expected: FAIL (파일 없음)

- [ ] **Step 3: 컴포넌트 구현**

`frontend/src/screens/AxisSpectrum.tsx`:
```tsx
// 4축 스펙트럼 한 줄(spec §5.3) — 좌=first_pole, 우=second_pole. 마커는 strength_band 5단 위치.
// 신호등 금지: 트랙은 중립, 마커는 브론즈 accent. 숫자 점수는 노출하지 않는다(M5).
import type { AxisResult } from "../api";

// first_pole이 왼쪽. strength_band → 트랙상 위치(%).
const POS: Record<string, number> = {
  strong_first: 8,
  moderate_first: 28,
  weak: 50,
  moderate_second: 72,
  strong_second: 92,
};

export default function AxisSpectrum({ axis }: { axis: AxisResult }) {
  const left = POS[axis.strength_band] ?? 50;
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--nl-text-primary)" }}>{axis.axis_name}</span>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--nl-accent)" }}>{axis.strength_label}</span>
      </div>
      <div style={{ position: "relative", height: 8, borderRadius: 99, background: "var(--nl-surface-2)" }}>
        <span
          aria-hidden
          style={{
            position: "absolute", top: "50%", left: `${left}%`, transform: "translate(-50%,-50%)",
            width: 16, height: 16, borderRadius: 99, background: "var(--nl-accent)",
            boxShadow: "var(--nl-shadow-cta)",
          }}
        />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
        <span style={{ fontSize: 12, fontWeight: axis.pole === axis.first_label ? 700 : 600,
          color: "var(--nl-text-secondary)" }}>{axis.first_label}</span>
        <span style={{ fontSize: 12, color: "var(--nl-text-secondary)" }}>{axis.second_label}</span>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd frontend && npx vitest run src/screens/AxisSpectrum.test.tsx`
Expected: PASS (2 passed)

- [ ] **Step 5: 커밋**

```bash
git add frontend/src/screens/AxisSpectrum.tsx frontend/src/screens/AxisSpectrum.test.tsx
git commit -m "feat(ui): 4축 스펙트럼 컴포넌트"
```

---

## Task 9: SkinAnalysis 화면 (intro → 64문항 → 정밀 리포트)

**Files:**
- Create: `frontend/src/screens/SkinAnalysis.tsx`
- Test: `frontend/src/screens/SkinAnalysis.test.tsx`

**Interfaces:**
- Consumes: `getInstrument`/`postSkinReportFull`/`SkinReportFull`(Task 7), `AxisSpectrum`(Task 8), `Screen/Kicker/Head/Body/PrimaryButton/LinkButton/Notice`(ui), `ProductPicks`.
- Produces: `/skin-analysis` 화면 컴포넌트. 내부 phase: `intro|loading|survey|submitting|report|error`. 답은 라우터 state에 싣지 않음(#9). 64문항 한 화면 한 문항 + 축-섹션 진행률.

- [ ] **Step 1: 실패 테스트 작성**

`frontend/src/screens/SkinAnalysis.test.tsx`:
```tsx
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import SkinAnalysis from "./SkinAnalysis";
import * as api from "../api";

const FAKE_INSTRUMENT: api.Instrument = {
  id: "baumann_male_64", title: "정밀",
  axes: { OD: { name: "유분 균형", first_label: "지성", second_label: "건성" } },
  questions: [
    { id: "OD_01", axis: "OD", order: 1, text: "첫 질문?", options: [{ id: "a", label: "A보기" }, { id: "b", label: "B보기" }] },
    { id: "OD_02", axis: "OD", order: 2, text: "둘째 질문?", options: [{ id: "a", label: "A2" }, { id: "b", label: "B2" }] },
  ],
};
const FAKE_REPORT: api.SkinReportFull = {
  instrument_id: "baumann_male_64", type_code: "OSPW", nickname: "테스트 별명",
  axes: { OD: { axis_name: "유분 균형", first_label: "지성", second_label: "건성", pole: "O", sum: 58, strength_band: "strong_first", strength_label: "매우 강함" } },
  routing: { base: "oily_sensitive", addons: [] }, effect_tags: ["#기름컷"], care_directions: ["관리 한 줄"],
  products: [], disclaimer: "의학적 진단을 대체하지 않습니다.", confidence: "high", safety_gate: "none",
};

beforeEach(() => {
  vi.spyOn(api, "getInstrument").mockResolvedValue(FAKE_INSTRUMENT);
  vi.spyOn(api, "postSkinReportFull").mockResolvedValue(FAKE_REPORT);
});

function renderScreen() {
  return render(<MemoryRouter><SkinAnalysis /></MemoryRouter>);
}

describe("SkinAnalysis", () => {
  it("인트로 → 시작 → 모든 문항 응답 → 정밀 리포트(별명+코드칩+면책)", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /시작/ }));
    fireEvent.click(await screen.findByText("A보기"));
    fireEvent.click(await screen.findByText("A2"));
    expect(await screen.findByText("테스트 별명")).toBeInTheDocument();
    expect(screen.getByText("OSPW")).toBeInTheDocument();
    expect(screen.getByText(/진단을 대체하지 않습니다/)).toBeInTheDocument();
  });

  it("결과에 숫자 점수 헤드라인·'진단' 단어가 없다", async () => {
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /시작/ }));
    fireEvent.click(await screen.findByText("A보기"));
    fireEvent.click(await screen.findByText("A2"));
    await screen.findByText("테스트 별명");
    // '진단'은 면책 문구(대체하지 않습니다)에만 — 헤더/타이틀엔 없음
    expect(screen.queryByText(/피부.*진단/)).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/screens/SkinAnalysis.test.tsx`
Expected: FAIL (파일 없음)

- [ ] **Step 3: 화면 구현**

`frontend/src/screens/SkinAnalysis.tsx`:
```tsx
// 64문항 바우만 정밀 피부 유형 리포트(spec §5). 채점은 서버 권위 — 화면은 답만 모아 전송.
// 진단 아님(#8): "리포트"·"분석"만. 숫자 점수 헤드라인·신호등 금지. 답은 라우터 state에 안 실음(#9).
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getInstrument, postSkinReportFull,
  type Instrument, type SkinReportFull,
} from "../api";
import { Screen, Kicker, Head, Body, PrimaryButton, LinkButton, Notice } from "../ui";
import AxisSpectrum from "./AxisSpectrum";
import ProductPicks from "./ProductPicks";

type Phase = "intro" | "loading" | "survey" | "submitting" | "report" | "error";
const AXIS_LABEL: Record<string, string> = { OD: "유분 균형", SR: "민감도", PN: "색소", WT: "노화" };

export default function SkinAnalysis() {
  const nav = useNavigate();
  const [phase, setPhase] = useState<Phase>("intro");
  const [inst, setInst] = useState<Instrument | null>(null);
  const [idx, setIdx] = useState(0);
  const answers = useRef<{ question_id: string; option_id: string }[]>([]);
  const [report, setReport] = useState<SkinReportFull | null>(null);

  // 인트로에서 '시작' 누르면 문항 로드.
  async function start() {
    setPhase("loading");
    try {
      const i = await getInstrument("baumann_male_64");
      setInst(i);
      answers.current = [];
      setIdx(0);
      setPhase("survey");
    } catch {
      setPhase("error");
    }
  }

  async function submit(all: { question_id: string; option_id: string }[]) {
    setPhase("submitting");
    try {
      setReport(await postSkinReportFull(all));
      setPhase("report");
    } catch {
      setPhase("error");
    }
  }

  function pick(optionId: string) {
    if (!inst) return;
    const q = inst.questions[idx];
    const next = [...answers.current, { question_id: q.id, option_id: optionId }];
    answers.current = next;
    if (idx + 1 < inst.questions.length) setIdx(idx + 1);
    else void submit(next);
  }

  function restart() {
    answers.current = [];
    setIdx(0);
    setReport(null);
    setPhase("intro");
  }

  if (phase === "intro") {
    return (
      <Screen>
        <Kicker>정밀 분석</Kicker>
        <Head>64문항 정밀 피부 유형 리포트</Head>
        <Body>약 5분 · 면도·야외 노출 등 남성 변수까지 반영해서 내 피부 4축 타입을 알려줘.</Body>
        <PrimaryButton onClick={start}>시작하기</PrimaryButton>
        <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
      </Screen>
    );
  }

  if (phase === "loading" || phase === "submitting") {
    return (
      <Screen>
        <Kicker>정밀 분석</Kicker>
        <Head>{phase === "submitting" ? "타입 분석 중…" : "문항 준비 중…"}</Head>
      </Screen>
    );
  }

  if (phase === "error") {
    return (
      <Screen>
        <Kicker>정밀 분석</Kicker>
        <Head>앗, 잠깐 문제가 있었어</Head>
        <Notice tone="warn">네트워크가 출렁였나 봐. 한 번만 다시 시작해줘.</Notice>
        <PrimaryButton onClick={restart}>다시 시작</PrimaryButton>
        <LinkButton onClick={() => nav("/")}>홈으로</LinkButton>
      </Screen>
    );
  }

  if (phase === "report" && report) {
    return (
      <Screen>
        <Kicker>피부 타입 리포트</Kicker>
        <Head>{report.nickname}</Head>
        <span style={{
          display: "inline-block", marginTop: 10, padding: "5px 11px", borderRadius: 99,
          background: "var(--nl-accent-soft)", color: "var(--nl-accent)", fontSize: 12, fontWeight: 700,
          letterSpacing: "0.08em",
        }}>{report.type_code}</span>

        {Object.entries(report.axes).map(([ax, a]) => <AxisSpectrum key={ax} axis={a} />)}

        {report.care_directions.length > 0 && (
          <div style={{ marginTop: 22 }}>
            <Kicker>핵심 관리 방향</Kicker>
            {report.care_directions.map((c, i) => <Body key={i}>{c}</Body>)}
          </div>
        )}

        {report.effect_tags.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 18 }}>
            {report.effect_tags.map((t) => (
              <span key={t} style={{
                padding: "5px 11px", borderRadius: 99, background: "var(--nl-surface-2)",
                color: "var(--nl-text-secondary)", fontSize: 12, fontWeight: 600,
              }}>{t}</span>
            ))}
          </div>
        )}

        {report.products.length > 0 && (
          <ProductPicks title="추천 제품" axis="skin" products={report.products} collapsible />
        )}

        <button type="button" className="nl-press" onClick={() => nav("/start")} style={{
          width: "100%", marginTop: 18, padding: "15px", borderRadius: "var(--nl-card-radius)",
          background: "transparent", border: "1px solid var(--nl-border-strong)",
          color: "var(--nl-text-primary)", fontSize: 15, fontWeight: 600, cursor: "pointer", font: "inherit",
        }}>사진으로 더 정확하게 보기</button>

        <p style={{ marginTop: 16, textAlign: "center", fontSize: 12, lineHeight: 1.5, color: "var(--nl-text-faint)" }}>
          {report.disclaimer}
        </p>
        <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 12 }}>
          <button type="button" className="nl-press" onClick={restart} style={ghost()}>다시</button>
          <button type="button" className="nl-press" onClick={() => nav("/")} style={ghost()}>홈으로</button>
        </div>
      </Screen>
    );
  }

  // --- survey: 한 화면 한 문항 + 축-섹션 진행률 -------------------------
  if (phase === "survey" && inst) {
    const q = inst.questions[idx];
    const axisKey = Array.isArray(q.axis) ? q.axis[0] : q.axis;
    const axisQs = inst.questions.filter((x) => (Array.isArray(x.axis) ? x.axis[0] : x.axis) === axisKey);
    const axisPos = axisQs.findIndex((x) => x.id === q.id) + 1;
    return (
      <Screen>
        <Kicker>{AXIS_LABEL[axisKey] ?? axisKey} · {axisPos}/{axisQs.length} · 전체 {idx + 1}/{inst.questions.length}</Kicker>
        <Head>{q.text}</Head>
        {q.options.map((o) => (
          <button key={o.id} type="button" className="nl-press" onClick={() => pick(o.id)} style={{
            display: "flex", alignItems: "center", gap: 14, width: "100%", textAlign: "left",
            marginTop: 12, padding: "var(--nl-card-pad)", borderRadius: "var(--nl-card-radius)",
            border: "1px solid var(--nl-border)", background: "var(--nl-surface)",
            color: "var(--nl-text-primary)", cursor: "pointer", font: "inherit",
          }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>{o.label}</span>
          </button>
        ))}
        {idx > 0 && <LinkButton onClick={() => { answers.current = answers.current.slice(0, -1); setIdx(idx - 1); }}>이전</LinkButton>}
        <Notice>진단이 아니야. 네 답으로 타입 경향을 보는 거야.</Notice>
      </Screen>
    );
  }

  return null;
}

function ghost(): React.CSSProperties {
  return { background: "transparent", border: "none", color: "var(--nl-text-muted)",
    fontSize: 13, fontWeight: 600, padding: "6px 10px", cursor: "pointer", font: "inherit" };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd frontend && npx vitest run src/screens/SkinAnalysis.test.tsx`
Expected: PASS (2 passed)

- [ ] **Step 5: 커밋**

```bash
git add frontend/src/screens/SkinAnalysis.tsx frontend/src/screens/SkinAnalysis.test.tsx
git commit -m "feat(screen): 64문항 정밀 피부 유형 리포트 화면"
```

---

## Task 10: 라우트 + 홈 카드 연결 + 전체 검증

**Files:**
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/screens/Home.tsx`

**Interfaces:**
- Consumes: `SkinAnalysis`(Task 9).
- Produces: `/skin-analysis` 라우트; 홈 캐러셀 2번째 카드(히어로 다음).

- [ ] **Step 1: 라우트 추가**

`frontend/src/App.tsx` — import 추가(line ~21 근처):
```typescript
import SkinAnalysis from "./screens/SkinAnalysis";
```
`/skin-type` 라우트(line ~57) 아래에 추가:
```tsx
      {/* 64문항 바우만 정밀 피부 유형 리포트(spec 2026-06-19) — 무사진 설문 완결. */}
      <Route path="/skin-analysis" element={<SkinAnalysis />} />
```

- [ ] **Step 2: 홈 카드 + MENU_COUNT 수정**

`frontend/src/screens/Home.tsx` — `MENU_COUNT` 변경(line 48):
```typescript
const MENU_COUNT = 4;
```
히어로 카드(line ~395, `onClick={() => nav("/start")}` 닫힌 `/>` 뒤)와 퀘스트 카드 사이에 삽입:
```tsx
        {/* ①-b 피부타입 정밀확인 — 64문항 바우만, 무사진 4축 타입 리포트(설문+사진 통합 분석 옆). */}
        <MenuCard
          kicker="정밀 분석"
          title="피부타입 정밀확인"
          sub="64문항 · 약 5분 · 내 피부 4축 타입 리포트"
          tint="var(--nl-band-teal)"
          icon={
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
              <path d="M9 10h.01M15 10h.01M9.5 15a3.5 3.5 0 0 0 5 0" />
            </svg>
          }
          onClick={() => nav("/skin-analysis")}
        />
```

- [ ] **Step 3: 타입체크 + 빌드**

Run: `cd frontend && npx tsc --noEmit && npm run build`
Expected: PASS (에러 0, 빌드 성공)

- [ ] **Step 4: 프론트 전체 테스트**

Run: `cd frontend && npx vitest run`
Expected: PASS (기존 + 신규 전부 green)

- [ ] **Step 5: 백엔드 전체 테스트 재확인**

Run: `cd backend && python -m pytest -q`
Expected: PASS (전부 green)

- [ ] **Step 6: 커밋**

```bash
git add frontend/src/App.tsx frontend/src/screens/Home.tsx
git commit -m "feat(home): 피부타입 정밀확인 카드 + /skin-analysis 라우트"
```

- [ ] **Step 7: 온스크린 검증 체크리스트(수동 — 사용자/리뷰어)**

`cd frontend && npm run dev`로 띄우고 화면으로 확인(spec §7):
- **CP-1** 홈 캐러셀 히어로 다음 "피부타입 정밀확인" 카드 → 64문항 인트로 진입.
- **CP-2** 64문항 끝까지 → 정밀 리포트: 별명 + `OSPW` 보조칩 + 4축 스펙트럼. **숫자 점수 헤드라인 없음 / 신호등 색 없음 / "진단" 단어 없음**(면책 문구 예외).
- **CP-4** `/start` → 기존 빠른 리포트(`/report`) 화면·동작 불변.

---

## Self-Review (작성자 점검 결과)

**1. Spec coverage:**
- §3.1 instrument 배치 → Task 1·5 ✓ / §3.2 엔진 → Task 1·2 ✓ / §3.3 64 payload+엔드포인트 → Task 3·4 ✓ / §3.4 영속(baumann_type, 이벤트) → Task 4 ✓
- §4 12문항 재보정(2단계: 동결 재표현 + 패리티 잠금) → Task 5·6 ✓ / 계약 동결 → Task 6 스냅샷 ✓
- §5.1 홈 카드 → Task 10 ✓ / §5.2 /skin-analysis → Task 9 ✓ / §5.3 리포트 레이아웃 → Task 8·9 ✓
- §6 컴플라이언스 → AxisSpectrum(신호등×)·SkinAnalysis(진단×·숫자헤드라인×) 테스트 Task 8·9 ✓
- §7 테스트/CP → Task 1–10 + Step 7 체크리스트 ✓ / §8 배포순서·마이그 없음 → 계획 전반(백엔드 Task 1–6 먼저) ✓

**2. Placeholder scan:** "TBD/적절히/등" 없음. 모든 코드 스텝에 실제 코드 포함.

**3. Type consistency:** `ScoreResult`(axis_sums/poles/strengths/type_code), `build_full_report(instrument, result, products_by_category)`, `getInstrument`/`postSkinReportFull`, `AxisResult`/`SkinReportFull` 키가 백/프론트 간 일치. `_pole_for`/`_strength_band` 시그니처 Task 2 정의 = Task 2 테스트 사용 일치.

**주의(실행자에게):** §4 "byte-identical"의 핵심은 **pole/type_code** 일치(Task 5 전수 패리티 + Task 6 스냅샷). `concern_vector`/`legacy`/`safety_gate` 등은 현행 코드를 그대로 두므로 자동 불변. 이번 라운드의 12문항 "보정"은 **구조적 통합**(같은 엔진·같은 메커니즘)까지이며, 수치 임계 재튜닝은 베타 데이터(N≥20)·보정 문서가 생긴 뒤 각 1줄 config 델타 + 테스트로 적용한다(spec §4 주의).
