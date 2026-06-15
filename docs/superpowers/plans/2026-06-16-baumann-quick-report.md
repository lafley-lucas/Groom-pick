# 바우만 빠른 진단 리포트 (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 14문항 설문(바우만 12 + 그루밍 2) → 서버 결정론 채점(바우만 16타입 + concern_vector) → concern_vector 가중 추천 루틴 → 사진 전 리포트 미리보기 화면. 끝은 여전히 셀피.

**Architecture:** 백엔드는 순수 채점 서비스(`baumann.py`) + 루틴/랭킹 서비스(`baumann_routine.py`) + 신규 엔드포인트 `POST/GET /api/skin-report`. 영속은 `users.baumann_type` 컬럼 1개 + 기존 `skin_type_self_report`/`sensitive_flag` 파생 저장(기존 스캔/칩 호환). 프론트는 `baumannQuestions.ts`(14문항) + `IntakeSurvey` 재작성 + 신규 `SkinReport` 화면(`/report`). 디자인은 현재 웜 크림 테마(`tokens.css`)·`ui.tsx` 프리미티브 재사용 — 새 색/이모지 금지.

**Tech Stack:** FastAPI + SQLAlchemy + Pydantic + Alembic (Python 3.11) / React + TS + Vite + Vitest + React Testing Library / react-router-dom.

**참조 spec:** `docs/superpowers/specs/2026-06-16-baumann-quick-report-design.md`

---

## File Structure

**백엔드 (생성):**
- `backend/app/services/baumann.py` — 순수 채점: 14답 중 q1~q12 → `BaumannProfile`(타입/축/플래그/게이트/concern_vector/신뢰도) + 레거시 4-type 파생.
- `backend/app/services/baumann_routine.py` — `resolve_routine`(base+addon) + `concern_keyword_boost`(seam) + `build_routine_steps`(DB 제품 랭킹).
- `backend/migrations/versions/0015_user_baumann_type.py` — `users.baumann_type` 컬럼.
- `backend/tests/test_baumann.py`, `backend/tests/test_baumann_routine.py`, `backend/tests/test_baumann_endpoint.py`.

**백엔드 (수정):**
- `backend/app/models/user.py` — `baumann_type` 매핑 추가.
- `backend/app/main.py` — `BaumannRequest` 모델 + `POST/GET /api/skin-report` 핸들러 + 리포트 직렬화.

**프론트 (생성):**
- `frontend/src/survey/baumannQuestions.ts` — 14문항 데이터 + 타입 + 친근한 타입명 + 컨셉밴드 라벨.
- `frontend/src/survey/reportStash.ts` — 리포트 세션 stash(IntakeSurvey↔SkinReport 공용, 의존성 0).
- `frontend/src/screens/SkinReport.tsx` — `/report` 리포트 화면.
- `frontend/src/screens/SkinReport.test.tsx`, `frontend/src/survey/baumannQuestions.test.ts`.

**프론트 (수정):**
- `frontend/src/api.ts` — `BaumannAnswers`/`SkinReport` 인터페이스 + `postSkinReport`/`getSkinReport`.
- `frontend/src/screens/IntakeSurvey.tsx` — 14문항 재작성, 완료 시 `/report` 이동(+ 기존 test 갱신).
- `frontend/src/App.tsx` — `/report` 라우트 추가.

---

## Task 1: 바우만 채점 서비스 (순수 함수)

**Files:**
- Create: `backend/app/services/baumann.py`
- Test: `backend/tests/test_baumann.py`

- [ ] **Step 1: 실패하는 테스트 작성**

`backend/tests/test_baumann.py`:

```python
"""바우만 빠른 진단 채점 — 순수·결정론. ZERO network / ZERO LLM.

판정은 서버 권위(핸드오프 §3 의사코드 1:1). 임계값은 전부 설계값(데이터 모이면 보정).
닫힌 집합 밖 코드는 ValueError — 자유 텍스트가 채점에 흘러들지 않게.
"""

import pytest

from app.services.baumann import score_baumann, BaumannProfile


def _answers(**over):
    """대표 기본답(중성·저민감·저색소·저노화) + 덮어쓰기."""
    base = {
        "q1": "neutral", "q2": "no", "q3": "none", "q4": "none", "q5": "none",
        "q6": "none", "q7": "short", "q8": "indoor", "q9": "u20",
        "q10": "none", "q11": "wet", "q12": "any",
    }
    base.update(over)
    return base


def test_returns_profile_dataclass():
    p = score_baumann(_answers())
    assert isinstance(p, BaumannProfile)


def test_oily_sensitive_pigment_wrinkle_type():
    """전체 번들 + 고민감(합≥4) + 고색소 + 노화 → O S P W."""
    p = score_baumann(_answers(
        q1="whole_oily", q3="often", q4="often", q7="long", q8="yes", q9="50p",
    ))
    assert p.baumann_type == "OSPW"


def test_dry_resistant_nonpigment_tight_type():
    """전체 건조 + 저민감 + 저색소 + 저노화 → D R N T."""
    p = score_baumann(_answers(q1="dry"))
    assert p.baumann_type == "DRNT"


def test_tzone_sets_combination_flag_and_oily():
    p = score_baumann(_answers(q1="tzone_only"))
    assert p.flags["combination"] is True
    assert p.baumann_type[0] == "O"


def test_dehydration_flag_from_q2():
    assert score_baumann(_answers(q2="yes")).flags["dehydration"] is True
    assert score_baumann(_answers(q2="no")).flags["dehydration"] is False


def test_sensitivity_threshold_is_four():
    """S축 임계=4(설계값): 합 3이면 R, 4면 S."""
    assert score_baumann(_answers(q3="some", q4="some", q5="some")).baumann_type[1] == "R"  # 3
    assert score_baumann(_answers(q3="often", q4="some")).baumann_type[1] == "S"  # 4


def test_subtype_hint_picks_strongest_axis():
    p = score_baumann(_answers(q4="often", q3="some"))  # redness 3 > folliculitis 1
    assert p.subtype_hint == "redness"


def test_safety_gate_passthrough():
    assert score_baumann(_answers(q10="severe")).safety_gate == "severe"
    assert score_baumann(_answers(q10="mild")).safety_gate == "mild"


def test_concern_vector_is_ten_bounded_dims():
    v = score_baumann(_answers()).concern_vector
    assert set(v) == {
        "sebum", "hydration", "pores", "texture", "pigment",
        "redness", "wrinkle", "trouble", "dark_circle", "tone",
    }
    assert all(0 <= n <= 100 for n in v.values())


def test_neutral_baseline_lowers_confidence():
    """q1=neutral → 유분축 신호 약함 → overall_confidence low."""
    assert score_baumann(_answers(q1="neutral")).overall_confidence == "low"
    assert score_baumann(_answers(q1="dry")).overall_confidence != "low"


def test_legacy_skin_type_mapping():
    """기존 2컬럼 호환 파생: combination flag 우선, 그다음 O/D, neutral→normal."""
    assert score_baumann(_answers(q1="tzone_only")).legacy_skin_type == "combination"
    assert score_baumann(_answers(q1="whole_oily")).legacy_skin_type == "oily"
    assert score_baumann(_answers(q1="dry")).legacy_skin_type == "dry"
    assert score_baumann(_answers(q1="neutral")).legacy_skin_type == "normal"


def test_legacy_sensitive_flag_buckets():
    assert score_baumann(_answers()).legacy_sensitive_flag == "none"  # s=0
    assert score_baumann(_answers(q3="some")).legacy_sensitive_flag == "mild"  # s=1
    assert score_baumann(
        _answers(q3="often", q4="often", q6="yes")
    ).legacy_sensitive_flag == "strong"  # s=9


@pytest.mark.parametrize("bad", [
    {"q1": "BOGUS"}, {"q3": "always"}, {"q9": "60s"}, {"q10": "panic"},
])
def test_rejects_codes_outside_closed_set(bad):
    with pytest.raises(ValueError):
        score_baumann(_answers(**bad))
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && python -m pytest tests/test_baumann.py -q`
Expected: FAIL — `ModuleNotFoundError: No module named 'app.services.baumann'`

- [ ] **Step 3: 최소 구현 작성**

`backend/app/services/baumann.py`:

```python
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
_S_WEIGHT = {"often": 3, "some": 1, "none": 0, "yes": 3}  # q3~q6 공용
_SUBTYPE = {"q3": "folliculitis", "q4": "redness", "q5": "sting_allergic"}
_P_Q7 = {"long": 3, "some": 1, "short": 0}
_P_Q8 = {"yes": 2, "mid": 1, "indoor": 0}
_W_Q8 = {"yes": 2, "mid": 1, "indoor": 0}
_W_Q9 = {"u20": 0, "30s": 1, "40s": 2, "50p": 3}


@dataclass(frozen=True)
class BaumannProfile:
    baumann_type: str                 # "OSPW"
    axes: dict[str, dict]             # {oil_dry:{pole,score,confidence}, ...}
    flags: dict[str, bool]           # {combination, dehydration}
    safety_gate: str                 # none|mild|severe
    subtype_hint: str | None         # folliculitis|redness|sting_allergic|None
    concern_vector: dict[str, int]   # 10 dims 0-100
    overall_confidence: str          # low|med|high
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
    best, best_w = None, 0
    for q, subtype in _SUBTYPE.items():
        w = _S_WEIGHT[answers[q]]
        if w > best_w:
            best, best_w = subtype, w
    return best


def _concern_vector(answers: dict[str, str], p: int, w: int) -> dict[str, int]:
    """설문 답 → 10dim concern 강도(0-100, 높을수록 두드러짐). Phase2 사진이 덮어쓸 슬롯(§6)."""
    sebum = {"whole_oily": 90, "tzone_only": 65, "neutral": 40, "dry": 15}[answers["q1"]]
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
    if od is None:
        return "low"
    if 3 <= s <= 5:
        return "low"
    return "med"


def score_baumann(answers: dict[str, str]) -> BaumannProfile:
    _validate(answers)

    od = _OD_BY_Q1[answers["q1"]]
    combination = answers["q1"] == "tzone_only"
    dehydration = answers["q2"] == "yes"
    od_letter = od or "O"
    od_conf = "med" if od else "low"

    s = sum(_S_WEIGHT[answers[q]] for q in ("q3", "q4", "q5", "q6"))
    sensitivity = "S" if s >= 4 else "R"
    subtype_hint = _argmax_subtype(answers)

    p = _P_Q7[answers["q7"]] + _P_Q8[answers["q8"]]
    pigment = "P" if p >= 3 else "N"

    w = _W_Q8[answers["q8"]] + _W_Q9[answers["q9"]]
    aging = "W" if w >= 3 else "T"

    baumann_type = od_letter + sensitivity + pigment + aging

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
            "oil_dry": {"pole": od_letter, "score": sebum_score(answers), "confidence": od_conf},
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


def sebum_score(answers: dict[str, str]) -> int:
    return {"whole_oily": 90, "tzone_only": 65, "neutral": 40, "dry": 15}[answers["q1"]]
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd backend && python -m pytest tests/test_baumann.py -q`
Expected: PASS (14 passed)

- [ ] **Step 5: 커밋**

```bash
git add backend/app/services/baumann.py backend/tests/test_baumann.py
git commit -m "feat(baumann): 바우만 16타입 결정론 채점 서비스 + concern_vector"
```

---

## Task 2: 루틴 라우팅 + concern_vector 적합도 부스트 (순수)

**Files:**
- Create: `backend/app/services/baumann_routine.py`
- Test: `backend/tests/test_baumann_routine.py`

이 태스크의 `concern_keyword_boost`가 핸드오프 §4 "적합도"의 **교체 가능한 seam**이다 — 카탈로그에 concern 속성 컬럼이 생기면 이 함수만 속성 매칭으로 교체.

- [ ] **Step 1: 실패하는 테스트 작성**

`backend/tests/test_baumann_routine.py`:

```python
"""루틴 라우팅(base+addon) + concern_vector 적합도 부스트 — 순수·결정론.

resolve_routine은 핸드오프 §4 그대로. concern_keyword_boost는 §4 '적합도'의 seam
(현재 이름-키워드 근사, 카탈로그 concern 컬럼 생기면 교체). severe는 제품 차단.
"""

import pytest

from app.services.baumann_routine import (
    resolve_routine,
    concern_keyword_boost,
    routine_categories,
)


def test_severe_blocks_products():
    r = resolve_routine("OSPW", "severe", {"combination": False, "dehydration": False})
    assert r["base"] == "SAFE_DERM"
    assert r["addons"] == []


@pytest.mark.parametrize("type_,expected_base", [
    ("OSNT", "oily_sensitive"),
    ("ORNT", "oily_resistant"),
    ("DSNT", "dry_sensitive"),
    ("DRNT", "dry_resistant"),
])
def test_base_from_od_and_sensitivity(type_, expected_base):
    r = resolve_routine(type_, "none", {"combination": False, "dehydration": False})
    assert r["base"] == expected_base


def test_addons_from_axes_and_flags():
    r = resolve_routine(
        "OSPW", "none", {"combination": True, "dehydration": True}
    )
    assert set(r["addons"]) == {"aging", "pigment_care", "zone_split", "hydration_boost"}


def test_no_addons_for_plain_type():
    r = resolve_routine("ORNT", "none", {"combination": False, "dehydration": False})
    assert r["addons"] == []


def test_routine_categories_core_plus_addon():
    """base 코어 + hydration_boost가 toner 단계를 더한다. severe면 빈 리스트."""
    cats = routine_categories("oily_sensitive", ["hydration_boost"])
    assert "gentle_cleanser" in cats and "moisturizer" in cats and "sunscreen" in cats
    assert "soothing" in cats          # sensitive base
    assert "toner" in cats             # hydration_boost
    assert routine_categories("SAFE_DERM", []) == []


def test_concern_boost_only_when_strong_and_keyword_matches():
    """강한 concern(>=60) + 카테고리 + 이름 키워드가 모두 맞을 때만 +1(결정론)."""
    strong_oil = {"sebum": 90}
    assert concern_keyword_boost("코스알엑스 약산성 젤", "gentle_cleanser", strong_oil) == 1
    # 키워드 불일치 → 0
    assert concern_keyword_boost("순한 크림 클렌저", "gentle_cleanser", strong_oil) == 0
    # 약한 concern(<60) → 0 (부스트 안 함)
    assert concern_keyword_boost("코스알엑스 약산성 젤", "gentle_cleanser", {"sebum": 40}) == 0
    # 카테고리 불일치 → 0
    assert concern_keyword_boost("진정 시카 크림", "gentle_cleanser", {"redness": 90}) == 0


def test_concern_boost_is_deterministic():
    v = {"redness": 90}
    a = concern_keyword_boost("시카 수딩 토너", "soothing", v)
    b = concern_keyword_boost("시카 수딩 토너", "soothing", v)
    assert a == b == 1
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && python -m pytest tests/test_baumann_routine.py -q`
Expected: FAIL — `ModuleNotFoundError: No module named 'app.services.baumann_routine'`

- [ ] **Step 3: 최소 구현 작성**

`backend/app/services/baumann_routine.py`:

```python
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
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd backend && python -m pytest tests/test_baumann_routine.py -q`
Expected: PASS (8 passed)

- [ ] **Step 5: 커밋**

```bash
git add backend/app/services/baumann_routine.py backend/tests/test_baumann_routine.py
git commit -m "feat(baumann): base+addon 루틴 라우팅 + concern_vector 적합도 seam"
```

---

## Task 3: 마이그레이션 — users.baumann_type

**Files:**
- Create: `backend/migrations/versions/0015_user_baumann_type.py`
- Modify: `backend/app/models/user.py` (after line 69, the `sensitive_flag` mapped_column)

- [ ] **Step 1: 모델에 컬럼 추가**

`backend/app/models/user.py` — `sensitive_flag` 줄 바로 아래에 추가:

```python
    sensitive_flag: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)

    # 바우만 빠른 진단(2026-06-16 spec). 4글자 코드(예 "OSPW"). null = 설문 전. 채점 권위는
    # services/baumann.py. 이 컬럼은 'MBTI 모먼트' 재조회용 — 제품 정렬엔 위의 파생 2값을 쓴다.
    baumann_type: Mapped[Optional[str]] = mapped_column(String(4), nullable=True)
```

- [ ] **Step 2: 마이그레이션 파일 작성**

`backend/migrations/versions/0015_user_baumann_type.py` (ASCII-only docstring — Windows console cp949 크래시 방지):

```python
"""user baumann_type - baumann quick report (2026-06-16 spec)

Adds users.baumann_type (4-letter code e.g. "OSPW"), the deterministic verdict of the
14-question quick report. NULL = not taken. Scoring authority is services/baumann.py;
the endpoint validates option codes so no free text lands here. The legacy
skin_type_self_report / sensitive_flag columns are still derived+written alongside, so
the existing scan ranking and "type confirm" chip keep working unchanged.

NOTE on the chain: main's head is 0014_user_skin_type (0013 lives on the unmerged branch
feat/product-image-url-backend). This revision points at 0014 so the suite's upgrade-head
round-trip passes on main.

Revision ID: 0015_user_baumann_type
Revises: 0014_user_skin_type
Create Date: 2026-06-16
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0015_user_baumann_type"
down_revision: Union[str, None] = "0014_user_skin_type"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("baumann_type", sa.String(length=4), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "baumann_type")
```

- [ ] **Step 3: 마이그레이션 라운드트립 확인**

Run: `cd backend && python -m alembic upgrade head && python -m alembic downgrade -1 && python -m alembic upgrade head`
Expected: 에러 없이 0015까지 적용/롤백/재적용 (단일 head).

- [ ] **Step 4: 커밋**

```bash
git add backend/app/models/user.py backend/migrations/versions/0015_user_baumann_type.py
git commit -m "feat(baumann): users.baumann_type 컬럼 + 마이그 0015"
```

---

## Task 4: 엔드포인트 POST/GET /api/skin-report

**Files:**
- Modify: `backend/app/main.py` — (a) import, (b) `BaumannRequest` 모델(SkinTypeRequest 근처 ~line 261 뒤), (c) 직렬화 헬퍼 + 핸들러(`/api/skin-type` 핸들러 뒤 ~line 1019)
- Test: `backend/tests/test_baumann_endpoint.py`

- [ ] **Step 1: 실패하는 테스트 작성**

`backend/tests/test_baumann_endpoint.py`:

```python
"""바우만 빠른 진단 API — POST/GET /api/skin-report. ZERO network / ZERO LLM.

POST: 14문항 중 q1~q12(닫힌 집합) 판정·users 영속·닫힌 집합 검증(422)·device 필수(400).
파생 2값(skin_type_self_report/sensitive_flag)도 함께 저장 → 기존 스캔/칩 호환.
severe → 루틴 빈 리스트 + safety_gate=severe. concern_vector 적합도로 제품 랭킹.
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base, get_session
from app.main import create_app
from app.models.catalog import Product
from app.models.user import User


@pytest.fixture
def client():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, future=True, expire_on_commit=False)

    def _override_session():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app = create_app()
    app.dependency_overrides[get_session] = _override_session
    try:
        yield TestClient(app), TestingSession
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def _seed(TestingSession, *, category, name, tier="T1", score100=80):
    s = TestingSession()
    try:
        s.add(Product(
            name=name, axis="skin", category=category, tier=tier, price_krw=10000,
            edu_note="왜 골랐는지 한 줄.", is_starter=(tier == "T1"), score100=score100,
        ))
        s.commit()
    finally:
        s.close()


def _answers(**over):
    base = {
        "q1": "neutral", "q2": "no", "q3": "none", "q4": "none", "q5": "none",
        "q6": "none", "q7": "short", "q8": "indoor", "q9": "u20",
        "q10": "none", "q11": "wet", "q12": "any",
    }
    base.update(over)
    return base


def _post(c, answers, device="dev-bm"):
    return c.post("/api/skin-report", headers={"X-Device-Id": device}, json=answers)


def test_post_requires_device_header(client):
    c, _ = client
    r = c.post("/api/skin-report", json=_answers())  # X-Device-Id 헤더 없음
    assert r.status_code == 400


def test_post_rejects_codes_outside_closed_set(client):
    c, _ = client
    bad = _answers()
    bad["q1"] = "당기고 푸석해"
    assert _post(c, bad).status_code == 422


def test_post_returns_report_and_persists_all_three(client):
    c, TestingSession = client
    data = _post(c, _answers(q1="whole_oily", q3="often", q4="often", q7="long", q8="yes", q9="50p")).json()
    assert data["baumann_type"] == "OSPW"
    assert data["safety_gate"] == "none"
    assert len(data["concern_bands"]) >= 4
    assert data["routine"]["base"] == "oily_sensitive"

    s = TestingSession()
    try:
        user = s.scalar(select(User).where(User.device_id == "dev-bm"))
        assert user.baumann_type == "OSPW"
        assert user.skin_type_self_report == "oily"     # 파생
        assert user.sensitive_flag == "strong"          # 파생(s>=6)
    finally:
        s.close()


def test_severe_gate_blocks_routine(client):
    c, _ = client
    data = _post(c, _answers(q10="severe")).json()
    assert data["safety_gate"] == "severe"
    assert data["routine"]["base"] == "SAFE_DERM"
    assert data["routine"]["steps"] == []


def test_routine_steps_carry_products_and_time(client):
    c, _ = client
    _seed(client[1], category="gentle_cleanser", name="라운드랩 1025 독도 클렌저")
    _seed(client[1], category="sunscreen", name="닥터지 그린 마일드 업 선")
    data = _post(c, _answers(q1="dry")).json()  # dry_resistant base
    steps = data["routine"]["steps"]
    cats = [s["category"] for s in steps]
    assert "gentle_cleanser" in cats and "sunscreen" in cats
    sun = [s for s in steps if s["category"] == "sunscreen"][0]
    assert sun["time"] == "am"
    cleanse = [s for s in steps if s["category"] == "gentle_cleanser"][0]
    assert cleanse["product"]["name"].startswith("라운드랩")


def test_concern_boost_reranks_within_category(client):
    """강한 유분 concern → 약산성 클렌저가 기본 정렬을 제치고 primary."""
    c, _ = client
    _seed(client[1], category="gentle_cleanser", name="순한 크림 클렌저", tier="T1", score100=90)
    _seed(client[1], category="gentle_cleanser", name="코스알엑스 약산성 젤", tier="T2", score100=70)
    data = _post(c, _answers(q1="whole_oily")).json()  # sebum 90 → 강한 concern
    cleanse = [s for s in data["routine"]["steps"] if s["category"] == "gentle_cleanser"][0]
    assert cleanse["product"]["name"] == "코스알엑스 약산성 젤"


def test_get_before_survey_returns_null(client):
    c, _ = client
    r = c.get("/api/skin-report", headers={"X-Device-Id": "dev-fresh"})
    assert r.status_code == 200
    assert r.json()["baumann_type"] is None
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd backend && python -m pytest tests/test_baumann_endpoint.py -q`
Expected: FAIL — 404 (라우트 없음) / assertion 에러.

- [ ] **Step 3: import 추가**

`backend/app/main.py` line 102 (`from app.services.skin_type import judge_skin_type, type_boost`) 바로 아래에 추가:

```python
from app.services.baumann import score_baumann, BaumannProfile
from app.services.baumann_routine import (
    resolve_routine,
    routine_categories,
    concern_keyword_boost,
    CATEGORY_TIME,
)
```

- [ ] **Step 4: BaumannRequest 모델 추가**

`backend/app/main.py` — `SkinTypeRequest` 클래스 끝(line 261, `q3: Literal[...]` 줄 뒤 빈 줄) 다음에 삽입:

```python
class BaumannRequest(BaseModel):
    """POST /api/skin-report — 바우만 빠른 진단 12문항(2026-06-16 spec). 그루밍 2문항(brow/hair)은
    프론트 sessionStorage 전용이라 서버로 오지 않는다. 보기 코드(닫힌 집합)만 — 자유 텍스트 422.
    """

    q1: Literal["whole_oily", "tzone_only", "neutral", "dry"]
    q2: Literal["yes", "no", "unsure"]
    q3: Literal["often", "some", "none"]
    q4: Literal["often", "some", "none"]
    q5: Literal["often", "some", "none"]
    q6: Literal["yes", "some", "none"]
    q7: Literal["long", "some", "short"]
    q8: Literal["yes", "mid", "indoor"]
    q9: Literal["u20", "30s", "40s", "50p"]
    q10: Literal["none", "mild", "severe"]
    q11: Literal["electric", "wet", "none"]
    q12: Literal["no_sticky", "any", "rich"]
```

- [ ] **Step 5: 직렬화 헬퍼 추가**

`backend/app/main.py` — `_skin_type_payload` 함수 정의(line 652) 바로 위에 삽입:

```python
# 컨셉 밴드(리포트 화면용): concern_vector dim → 표시 라벨 + 레벨. 빨강 금지(#4) — 프론트가 색 결정.
_CONCERN_BAND_DIMS = [
    ("sebum", "유분"),
    ("hydration", "수분"),
    ("redness", "민감"),
    ("pigment", "색소"),
    ("wrinkle", "탄력"),
]


def _concern_bands(vector: dict[str, int]) -> list[dict]:
    """5개 표시 밴드. level: good(<33)/normal(33~66)/watch(>66). '답변 기반'은 프론트 카피."""
    out = []
    for dim, label in _CONCERN_BAND_DIMS:
        score = vector.get(dim, 0)
        level = "good" if score < 33 else "normal" if score <= 66 else "watch"
        out.append({"dim": dim, "label": label, "level": level, "score": score})
    return out


def _baumann_type_name(profile: BaumannProfile) -> str:
    """친근한 타입명(설계 카피 — 보정 가능). 4글자 코드는 화면이 따로 크게 보여준다."""
    od, sens = profile.baumann_type[0], profile.baumann_type[1]
    if profile.legacy_skin_type == "normal":
        return "균형 잡힌 중성형"
    skin_word = "지성" if od == "O" else "건성"
    sens_word = "예민" if sens == "S" else "단단"
    combo = " 복합" if profile.flags["combination"] else ""
    return f"{sens_word} {skin_word}{combo}형"


def _routine_payload(session: Session, profile: BaumannProfile) -> dict:
    """base+addon → 카테고리별 제품 1개(concern_vector 적합도로 재정렬) + AM/PM 단계.

    제품 정렬 = (concern 적합도 ↓, 기존 타입 가중 type_boost ↓, tier, score100 ↓, name).
    적합도가 핸드오프 §4의 새 입력(C2) — concern_keyword_boost가 seam. severe면 steps=[].
    """
    routing = resolve_routine(profile.baumann_type, profile.safety_gate, profile.flags)
    steps: list[dict] = []
    for category in routine_categories(routing["base"], routing["addons"]):
        rows = list(session.scalars(select(Product).where(Product.category == category)))
        shown = [p for p in rows if (p.edu_note or "").strip()]
        shown.sort(
            key=lambda p: (
                -concern_keyword_boost(p.name, category, profile.concern_vector),
                -type_boost(p.name, category, profile.legacy_skin_type, profile.legacy_sensitive_flag),
                _TIER_ORDER.get(p.tier or "T3", 3),
                -(p.score100 or 0),
                p.name,
            )
        )
        steps.append({
            "time": CATEGORY_TIME.get(category, "both"),
            "category": category,
            "product": _product_card(shown[0]) if shown else None,
            "edu_note": shown[0].edu_note if shown else None,
        })
    return {"base": routing["base"], "addons": routing["addons"], "steps": steps}


def _skin_report_payload(session: Session, profile: BaumannProfile) -> dict:
    return {
        "baumann_type": profile.baumann_type,
        "type_name": _baumann_type_name(profile),
        "axes": profile.axes,
        "flags": profile.flags,
        "safety_gate": profile.safety_gate,
        "concern_bands": _concern_bands(profile.concern_vector),
        "routine": _routine_payload(session, profile),
        "confidence": profile.overall_confidence,
    }
```

- [ ] **Step 6: 핸들러 추가**

`backend/app/main.py` — `submit_skin_type` 핸들러 끝(line 1019, `return JSONResponse(content=_skin_type_payload(...))` 뒤) 다음 줄에 삽입:

```python
    # --- 바우만 빠른 진단 리포트 (2026-06-16 spec) -------------------------
    @app.post("/api/skin-report", dependencies=[Depends(enforce_write_rate_limit)])
    async def submit_skin_report(
        body: BaumannRequest,
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """14문항 중 q1~q12 판정 → 리포트(타입/밴드/루틴) 응답 + users 영속.

        영속은 baumann_type + 파생 2값(skin_type_self_report/sensitive_flag) — 이후 셀피
        스캔 제품정렬·'타입 확인' 칩이 그대로 작동. 채점 권위는 서버(결정론, 2차 LLM 금지).
        A5/#9: 보기 코드만 — 이미지/점수/자유 텍스트 없음.
        """
        profile = score_baumann(body.model_dump())
        user = _upsert_user(session, device_id)
        user.baumann_type = profile.baumann_type
        user.skin_type_self_report = profile.legacy_skin_type
        user.sensitive_flag = profile.legacy_sensitive_flag
        log_event(
            session,
            event_type="baumann_report",
            user_id=user.id,
            meta={"baumann_type": profile.baumann_type, "gate": profile.safety_gate},
        )
        session.commit()
        return JSONResponse(content=_skin_report_payload(session, profile))

    @app.get("/api/skin-report")
    async def get_skin_report(
        device_id: str = Depends(_require_device_id),
        session: Session = Depends(get_session),
    ) -> JSONResponse:
        """저장된 baumann_type 재조회(MBTI 모먼트). read-only — 행 생성 안 함.

        루틴/밴드는 원답이 없으면 재계산할 수 없으므로 baumann_type만 돌려준다(화면이 칩으로만 표시).
        """
        user = session.scalar(select(User).where(User.device_id == device_id))
        return JSONResponse(content={"baumann_type": user.baumann_type if user else None})
```

- [ ] **Step 7: 테스트 통과 확인**

Run: `cd backend && python -m pytest tests/test_baumann_endpoint.py -q`
Expected: PASS (8 passed)

- [ ] **Step 8: 백엔드 전체 회귀 확인**

Run: `cd backend && python -m pytest -q`
Expected: 기존 스위트 포함 전부 PASS (특히 test_skin_type_endpoint.py 회귀 0).

- [ ] **Step 9: 커밋**

```bash
git add backend/app/main.py backend/tests/test_baumann_endpoint.py
git commit -m "feat(baumann): POST/GET /api/skin-report 엔드포인트 + 리포트 직렬화"
```

---

## Task 5: 프론트 문항 데이터 — baumannQuestions.ts

**Files:**
- Create: `frontend/src/survey/baumannQuestions.ts`
- Test: `frontend/src/survey/baumannQuestions.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성**

`frontend/src/survey/baumannQuestions.test.ts`:

```typescript
/** 바우만 14문항 데이터 무결성 — 백엔드 닫힌 집합과 1:1, 12 baumann + 2 grooming. */
import { describe, it, expect } from "vitest";
import { BAUMANN_QUESTIONS, GROOMING_QUESTIONS, baumannTypeName } from "./baumannQuestions";

describe("문항 데이터", () => {
  it("바우만 12 + 그루밍 2 = 14문항", () => {
    expect(BAUMANN_QUESTIONS).toHaveLength(12);
    expect(GROOMING_QUESTIONS).toHaveLength(2);
  });

  it("바우만 키는 q1..q12 순서다(백엔드 BaumannRequest와 1:1)", () => {
    expect(BAUMANN_QUESTIONS.map((q) => q.key)).toEqual(
      ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11", "q12"],
    );
  });

  it("모든 보기는 코드+라벨을 가진다(빈 값 없음)", () => {
    for (const q of [...BAUMANN_QUESTIONS, ...GROOMING_QUESTIONS]) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      for (const o of q.options) {
        expect(o.code).toBeTruthy();
        expect(o.label).toBeTruthy();
      }
    }
  });

  it("진단 단어가 문항에 새지 않는다(#8)", () => {
    for (const q of BAUMANN_QUESTIONS) {
      expect(q.question).not.toMatch(/진단/);
    }
  });
});

describe("baumannTypeName", () => {
  it("코드+플래그로 친근한 이름을 만든다(설계 카피)", () => {
    expect(baumannTypeName("OSPW", { combination: false })).toContain("지성");
    expect(baumannTypeName("DRNT", { combination: false })).toContain("건성");
    expect(baumannTypeName("OSPW", { combination: true })).toContain("복합");
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/survey/baumannQuestions.test.ts`
Expected: FAIL — cannot resolve `./baumannQuestions`.

- [ ] **Step 3: 최소 구현 작성**

`frontend/src/survey/baumannQuestions.ts`:

```typescript
// 바우만 빠른 진단 14문항 단일 출처(2026-06-16 spec). 보기 코드는 백엔드 BaumannRequest와
// 1:1 닫힌 집합 — 절대 임의 변경 금지. q1~q12는 서버로(POST /api/skin-report), 그루밍 2문항은
// sessionStorage 전용(grooming.ts). 진단 아님(#8): 관찰/습관만 묻고 타입은 서버가 계산.
import type { BaumannAnswers } from "../api";
import type { GroomingAnswers } from "./grooming";

export interface SurveyOption {
  code: string;
  label: string;
}
export interface SurveyQuestion<K> {
  key: K;
  question: string;
  hint?: string;
  options: SurveyOption[];
}

export const BAUMANN_QUESTIONS: SurveyQuestion<keyof BaumannAnswers>[] = [
  {
    key: "q1",
    question: "주말에 세수하고 아무것도 안 바르면 얼굴 기름기가 어때?",
    hint: "대충 평소 느낌이면 돼. 1분이면 끝나.",
    options: [
      { code: "whole_oily", label: "전체적으로 번들거려" },
      { code: "tzone_only", label: "T존(이마·코)만 기름지고 볼·턱은 보통·건조" },
      { code: "neutral", label: "별로 안 기름져요, 보통" },
      { code: "dry", label: "전체적으로 당기고 푸석" },
    ],
  },
  {
    key: "q2",
    question: "기름은 도는데 동시에 속은 당기거나 건조할 때 있어?",
    options: [
      { code: "yes", label: "그렇다" },
      { code: "no", label: "아니다" },
      { code: "unsure", label: "잘 모르겠어" },
    ],
  },
  {
    key: "q3",
    question: "면도하고 나면 화끈거리거나 뾰루지·붉은점 생겨?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "없음 / 면도 안 함" },
    ],
  },
  {
    key: "q4",
    question: "열·매운음식·술·당황하면 얼굴 잘 붉어져?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "거의 없음" },
    ],
  },
  {
    key: "q5",
    question: "새 화장품이나 특정 향에 따갑거나 가렵거나 트러블 나?",
    options: [
      { code: "often", label: "자주" },
      { code: "some", label: "가끔" },
      { code: "none", label: "거의 없음" },
    ],
  },
  {
    key: "q6",
    question: "아토피·지루성·접촉성 피부염 겪었거나 관리 중이야?",
    options: [
      { code: "yes", label: "있다 / 관리 중" },
      { code: "some", label: "트러블이 가끔" },
      { code: "none", label: "없다" },
    ],
  },
  {
    key: "q7",
    question: "여드름·상처 자국이 거뭇하게 오래 남아?",
    options: [
      { code: "long", label: "오래 감" },
      { code: "some", label: "조금" },
      { code: "short", label: "금방 옅어져" },
    ],
  },
  {
    key: "q8",
    question: "일상에서 자외선(야외·운동·군대 등) 많이 받고 선크림 잘 안 발라?",
    options: [
      { code: "yes", label: "그렇다" },
      { code: "mid", label: "보통" },
      { code: "indoor", label: "실내 위주 / 잘 발라요" },
    ],
  },
  {
    key: "q9",
    question: "나이대가 어떻게 돼?",
    options: [
      { code: "u20", label: "20대 이하" },
      { code: "30s", label: "30대" },
      { code: "40s", label: "40대" },
      { code: "50p", label: "50대+" },
    ],
  },
  {
    key: "q10",
    question: "지금 얼굴에 올라온 트러블 상태는?",
    options: [
      { code: "none", label: "없음 / 거의 없음" },
      { code: "mild", label: "좁쌀 몇 개 국소" },
      { code: "severe", label: "넓게 붉고 붓거나 곪음·아픔" },
    ],
  },
  {
    key: "q11",
    question: "면도는 주로 어떻게 해?",
    options: [
      { code: "electric", label: "전기면도" },
      { code: "wet", label: "습식 날 면도" },
      { code: "none", label: "거의 안 함" },
    ],
  },
  {
    key: "q12",
    question: "제품 제형 취향은?",
    options: [
      { code: "no_sticky", label: "끈적이는 거 싫어" },
      { code: "any", label: "상관없어" },
      { code: "rich", label: "촉촉·리치한 게 좋아" },
    ],
  },
];

export const GROOMING_QUESTIONS: SurveyQuestion<keyof GroomingAnswers>[] = [
  {
    key: "brow",
    question: "눈썹 정리, 할 줄 알아?",
    options: [
      { code: "can", label: "할 줄 알아" },
      { code: "novice", label: "안 해봤어" },
    ],
  },
  {
    key: "hair",
    question: "털 정리는 어디까지 해?",
    options: [
      { code: "full", label: "수염·눈썹·코털·구렛나루까지 다 해" },
      { code: "some", label: "눈썹이랑 면도 정도만" },
      { code: "minimal", label: "면도만 해" },
    ],
  },
];

// 친근한 타입명(설계 카피 — 보정 가능). 4글자 코드는 화면이 따로 크게 보여준다.
export function baumannTypeName(
  baumannType: string,
  flags: { combination: boolean },
): string {
  const od = baumannType[0];
  const sens = baumannType[1];
  const skinWord = od === "O" ? "지성" : "건성";
  const sensWord = sens === "S" ? "예민" : "단단";
  const combo = flags.combination ? " 복합" : "";
  return `${sensWord} ${skinWord}${combo}형`;
}

// 컨셉 밴드 라벨(서버 _CONCERN_BAND_DIMS와 일치). dim → 한글 라벨.
export const CONCERN_BAND_LABEL: Record<string, string> = {
  sebum: "유분",
  hydration: "수분",
  redness: "민감",
  pigment: "색소",
  wrinkle: "탄력",
};
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd frontend && npx vitest run src/survey/baumannQuestions.test.ts`
Expected: PASS. (타입 에러가 나면 Task 6의 `BaumannAnswers`가 아직 없어서다 — Task 6과 함께 통과하므로, 이 시점에선 `npx tsc --noEmit`은 Task 6 뒤에 돌린다.)

- [ ] **Step 5: 커밋**

```bash
git add frontend/src/survey/baumannQuestions.ts frontend/src/survey/baumannQuestions.test.ts
git commit -m "feat(baumann): 프론트 14문항 데이터 + 타입명/밴드 라벨"
```

---

## Task 6: API 계약 — BaumannAnswers / SkinReport

**Files:**
- Modify: `frontend/src/api.ts` — `SkinTypeResponse` 정의(line 229) 바로 뒤에 삽입

- [ ] **Step 1: 인터페이스 + 함수 추가**

`frontend/src/api.ts` — `SkinTypeResponse` 인터페이스 닫는 `}` (line 229) 다음에 삽입:

```typescript
// --- 바우만 빠른 진단 (2026-06-16 spec) ---
// 보기 코드는 백엔드 BaumannRequest와 1:1 닫힌 집합. q1~q12만 서버로(그루밍은 sessionStorage).
export interface BaumannAnswers {
  q1: "whole_oily" | "tzone_only" | "neutral" | "dry";
  q2: "yes" | "no" | "unsure";
  q3: "often" | "some" | "none";
  q4: "often" | "some" | "none";
  q5: "often" | "some" | "none";
  q6: "yes" | "some" | "none";
  q7: "long" | "some" | "short";
  q8: "yes" | "mid" | "indoor";
  q9: "u20" | "30s" | "40s" | "50p";
  q10: "none" | "mild" | "severe";
  q11: "electric" | "wet" | "none";
  q12: "no_sticky" | "any" | "rich";
}

export interface ConcernBand {
  dim: string;
  label: string;
  level: "good" | "normal" | "watch";
  score: number;
}

export interface RoutineStep {
  time: "both" | "am" | "pm";
  category: string;
  product: ProductCard | null;
  edu_note: string | null;
}

export interface SkinReport {
  baumann_type: string; // "OSPW"
  type_name: string;
  axes: Record<string, { pole: string; score: number; confidence: string }>;
  flags: { combination: boolean; dehydration: boolean };
  safety_gate: "none" | "mild" | "severe";
  concern_bands: ConcernBand[];
  routine: { base: string; addons: string[]; steps: RoutineStep[] };
  confidence: "low" | "med" | "high";
}

export function postSkinReport(answers: BaumannAnswers): Promise<SkinReport> {
  return postJson<SkinReport>("/api/skin-report", answers);
}

export function getSkinReportType(): Promise<{ baumann_type: string | null }> {
  return getJson<{ baumann_type: string | null }>("/api/skin-report");
}
```

- [ ] **Step 2: 타입체크 확인**

Run: `cd frontend && npx tsc --noEmit`
Expected: PASS (Task 5의 `baumannQuestions.ts`가 `BaumannAnswers`를 import하므로 이제 해소됨).

- [ ] **Step 3: 커밋**

```bash
git add frontend/src/api.ts
git commit -m "feat(baumann): api 계약 BaumannAnswers/SkinReport + postSkinReport"
```

---

## Task 7: 리포트 stash 모듈 + IntakeSurvey 14문항 재작성 (완료 → /report)

**Files:**
- Create: `frontend/src/survey/reportStash.ts` (세션 stash — IntakeSurvey/SkinReport 공용)
- Modify: `frontend/src/screens/IntakeSurvey.tsx` (전체 재작성)
- Modify: `frontend/src/screens/IntakeSurvey.test.tsx` (14문항 + /report 이동으로 갱신)

stash 키 `gp_skin_report`로 리포트를 세션에 남겨 `/report`가 즉시 읽는다(새로고침 폴백은 Task 8에서 GET).
stash를 **별도 모듈**로 두는 이유: SkinReport가 IntakeSurvey를 import하면 `useFaceLandmarker`(무거운
카메라 의존)까지 끌려와 테스트가 깨진다 — 키/읽기/쓰기를 의존성 없는 작은 모듈로 분리한다.

- [ ] **Step 1: stash 모듈 작성**

`frontend/src/survey/reportStash.ts`:

```typescript
// 바우만 리포트 세션 stash — IntakeSurvey가 쓰고 SkinReport가 읽는다. 이미지·PII 0(#9): 타입/밴드/
// 루틴(제품 카드)만. 세션 종료 시 소멸. 의존성 없는 작은 모듈(SkinReport가 카메라 import를 안 끌도록).
import type { SkinReport } from "../api";

export const REPORT_STASH_KEY = "gp_skin_report";

export function stashReport(report: SkinReport): void {
  try {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(report));
  } catch {
    /* 저장 실패는 무시 — /report가 GET 폴백으로 칩만 띄운다. */
  }
}

export function readReport(): SkinReport | null {
  try {
    const raw = sessionStorage.getItem(REPORT_STASH_KEY);
    return raw ? (JSON.parse(raw) as SkinReport) : null;
  } catch {
    return null;
  }
}
```

- [ ] **Step 2: 테스트 갱신(실패 확인용)**

`frontend/src/screens/IntakeSurvey.test.tsx` 전체를 교체:

```tsx
/** 통합 설문 14문항(바우만12+그루밍2) → 완료 시 postSkinReport + /report 이동. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import IntakeSurvey from "./IntakeSurvey";

const navigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigate };
});

const postSkinReport = vi.fn();
vi.mock("../api", () => ({ postSkinReport: (a: unknown) => postSkinReport(a) }));
vi.mock("../camera/useFaceLandmarker", () => ({ preloadFaceLandmarker: vi.fn() }));

beforeEach(() => {
  navigate.mockClear();
  postSkinReport.mockReset();
  postSkinReport.mockResolvedValue({ baumann_type: "DRNT", safety_gate: "none" });
  sessionStorage.clear();
});

function answerAll() {
  // 14문항: 각 화면의 첫 보기를 누른다(자동 진행).
  for (let i = 0; i < 14; i++) {
    const first = screen.getAllByRole("button")[0];
    fireEvent.click(first);
  }
}

describe("IntakeSurvey", () => {
  it("14문항을 한 화면씩 진행하고 진행표시가 보인다", () => {
    render(<MemoryRouter><IntakeSurvey /></MemoryRouter>);
    expect(screen.getByText(/1\/14/)).toBeInTheDocument();
  });

  it("완료 시 postSkinReport 호출 + 리포트 stash + /report 이동", async () => {
    render(<MemoryRouter><IntakeSurvey /></MemoryRouter>);
    answerAll();
    await waitFor(() => expect(postSkinReport).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/report"));
    expect(sessionStorage.getItem("gp_skin_report")).toContain("DRNT");
  });

  it("postSkinReport 실패 시 폴백으로 /trouble 이동(흐름 유지)", async () => {
    postSkinReport.mockRejectedValue(new Error("net"));
    render(<MemoryRouter><IntakeSurvey /></MemoryRouter>);
    answerAll();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/trouble"));
  });
});
```

- [ ] **Step 3: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/screens/IntakeSurvey.test.tsx`
Expected: FAIL (현재 IntakeSurvey는 5문항·/trouble 이동).

- [ ] **Step 4: IntakeSurvey 재작성**

`frontend/src/screens/IntakeSurvey.tsx` 전체 교체:

```tsx
// 통합 설문(2026-06-16): 바우만 12문항 + 그루밍 2문항 = 14. 한 화면 한 문항·탭 자동진행.
// q1~q12 → postSkinReport(서버 채점), 그루밍 2 → sessionStorage. 완료 → 리포트 stash → /report.
// 끝은 여전히 셀피: /report의 CTA가 /trouble→/capture로 잇는다(§3 불변식). 진단 아님(#8).
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { postSkinReport, type BaumannAnswers, type SkinReport } from "../api";
import { preloadFaceLandmarker } from "../camera/useFaceLandmarker";
import { BAUMANN_QUESTIONS, GROOMING_QUESTIONS } from "../survey/baumannQuestions";
import { setGrooming, type GroomingAnswers } from "../survey/grooming";
import { stashReport } from "../survey/reportStash";
import { Screen, Kicker, Head, Body, Notice } from "../ui";

const TOTAL = BAUMANN_QUESTIONS.length + GROOMING_QUESTIONS.length; // 14

export default function IntakeSurvey() {
  const nav = useNavigate();
  const [baumann, setBaumann] = useState<Partial<BaumannAnswers>>({});
  const [groom, setGroom] = useState<Partial<GroomingAnswers>>({});

  // 진행 인덱스: 바우만 12개를 순서대로 채우고, 그다음 그루밍 2개.
  const bIdx = BAUMANN_QUESTIONS.findIndex((q) => !(baumann as Record<string, unknown>)[q.key]);
  const inBaumann = bIdx !== -1;
  const gIdx = GROOMING_QUESTIONS.findIndex((q) => !(groom as Record<string, unknown>)[q.key]);
  const idx = inBaumann ? bIdx : BAUMANN_QUESTIONS.length + (gIdx === -1 ? 0 : gIdx);
  const q = inBaumann ? BAUMANN_QUESTIONS[bIdx] : GROOMING_QUESTIONS[Math.max(gIdx, 0)];

  function finalize(b: BaumannAnswers, g: GroomingAnswers) {
    setGrooming(g);
    preloadFaceLandmarker(); // 카메라 화면 체감 단축(IntakeChoice와 동일 패턴)
    postSkinReport(b)
      .then((report: SkinReport) => {
        stashReport(report); // 세션 stash → /report가 즉시 읽는다(새로고침 폴백은 GET)
        nav("/report");
      })
      .catch(() => {
        // 리포트 실패: 핵심 흐름(셀피)은 그대로 — 트러블 자가보고로 직행(graceful).
        nav("/trouble");
      });
  }

  function pick(code: string) {
    if (inBaumann) {
      const next = { ...baumann, [q.key]: code } as Partial<BaumannAnswers>;
      setBaumann(next);
      maybeFinish(next, groom);
      return;
    }
    const next = { ...groom, [q.key]: code } as Partial<GroomingAnswers>;
    setGroom(next);
    maybeFinish(baumann, next);
  }

  function maybeFinish(b: Partial<BaumannAnswers>, g: Partial<GroomingAnswers>) {
    const bDone = BAUMANN_QUESTIONS.every((x) => (b as Record<string, unknown>)[x.key]);
    const gDone = GROOMING_QUESTIONS.every((x) => (g as Record<string, unknown>)[x.key]);
    if (bDone && gDone) finalize(b as BaumannAnswers, g as GroomingAnswers);
  }

  return (
    <Screen>
      <Kicker>설문 · {idx + 1}/{TOTAL}</Kicker>
      <Head>{q.question}</Head>
      {"hint" in q && q.hint && <Body>{q.hint}</Body>}
      {idx === BAUMANN_QUESTIONS.length && (
        <Body>이제 그루밍 습관만 두 개 더 — 너한테 맞게 골라주려고.</Body>
      )}

      {q.options.map((o) => (
        <button
          key={o.code}
          type="button"
          className="nl-press"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            width: "100%",
            textAlign: "left",
            marginTop: 12,
            padding: "var(--nl-card-pad)",
            borderRadius: "var(--nl-card-radius)",
            border: "1px solid var(--nl-border)",
            background: "var(--nl-surface)",
            color: "var(--nl-text-primary)",
            cursor: "pointer",
            font: "inherit",
          }}
          onClick={() => pick(o.code)}
        >
          <span style={{ fontSize: 15, fontWeight: 600 }}>{o.label}</span>
        </button>
      ))}

      <Notice>진단이 아니야. 네 답으로 더 잘 맞는 걸 고르려는 거야.</Notice>
    </Screen>
  );
}
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `cd frontend && npx vitest run src/screens/IntakeSurvey.test.tsx`
Expected: PASS (3 passed).

- [ ] **Step 6: 커밋**

```bash
git add frontend/src/survey/reportStash.ts frontend/src/screens/IntakeSurvey.tsx frontend/src/screens/IntakeSurvey.test.tsx
git commit -m "feat(baumann): 리포트 stash 모듈 + IntakeSurvey 14문항 재작성 → /report"
```

---

## Task 8: 리포트 화면 SkinReport.tsx + 라우트

**Files:**
- Create: `frontend/src/screens/SkinReport.tsx`
- Create: `frontend/src/screens/SkinReport.test.tsx`
- Modify: `frontend/src/App.tsx` (import + 라우트)

- [ ] **Step 1: 실패하는 테스트 작성**

`frontend/src/screens/SkinReport.test.tsx`:

```tsx
/** 리포트 화면: stash에서 읽어 타입 히어로/밴드/루틴 렌더, severe면 피부과 카드, CTA→/trouble. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SkinReport from "./SkinReport";
import { REPORT_STASH_KEY } from "../survey/reportStash";
import type { SkinReport as SkinReportData } from "../api";

const navigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigate };
});
vi.mock("../api", () => ({ getSkinReportType: vi.fn() }));

const REPORT: SkinReportData = {
  baumann_type: "OSPW",
  type_name: "예민 지성형",
  axes: {},
  flags: { combination: false, dehydration: false },
  safety_gate: "none",
  concern_bands: [
    { dim: "sebum", label: "유분", level: "watch", score: 90 },
    { dim: "hydration", label: "수분", level: "normal", score: 50 },
  ],
  routine: {
    base: "oily_sensitive",
    addons: ["aging"],
    steps: [
      { time: "both", category: "gentle_cleanser", product: { id: "1", name: "약산성 젤", category: "gentle_cleanser", price_band: "₩10,000", source_url: null, edu_note: "왜 골랐나", is_starter: true }, edu_note: "왜 골랐나" },
    ],
  },
  confidence: "low",
};

beforeEach(() => {
  navigate.mockClear();
  sessionStorage.clear();
});

describe("SkinReport", () => {
  it("stash 리포트로 타입 코드+이름과 밴드를 그린다", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(screen.getByText("OSPW")).toBeInTheDocument();
    expect(screen.getByText(/예민 지성형/)).toBeInTheDocument();
    expect(screen.getByText("유분")).toBeInTheDocument();
    expect(screen.getByText(/약산성 젤/)).toBeInTheDocument();
  });

  it("'답변 기반(측정 아님)' 문구를 노출한다(#4)", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(screen.getByText(/답변 기반/)).toBeInTheDocument();
  });

  it("CTA를 누르면 /trouble로 간다(사진 정밀화)", () => {
    sessionStorage.setItem(REPORT_STASH_KEY, JSON.stringify(REPORT));
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    fireEvent.click(screen.getByText(/사진/));
    expect(navigate).toHaveBeenCalledWith("/trouble");
  });

  it("severe면 피부과 권유 카드, 루틴 제품 숨김", () => {
    sessionStorage.setItem(
      REPORT_STASH_KEY,
      JSON.stringify({ ...REPORT, safety_gate: "severe", routine: { base: "SAFE_DERM", addons: [], steps: [] } }),
    );
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(screen.getByText(/피부과/)).toBeInTheDocument();
    expect(screen.queryByText(/약산성 젤/)).not.toBeInTheDocument();
  });

  it("stash 없으면 /start로 리다이렉트", () => {
    render(<MemoryRouter><SkinReport /></MemoryRouter>);
    expect(navigate).toHaveBeenCalledWith("/start", { replace: true });
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd frontend && npx vitest run src/screens/SkinReport.test.tsx`
Expected: FAIL — cannot resolve `./SkinReport`.

- [ ] **Step 3: SkinReport 화면 작성**

`frontend/src/screens/SkinReport.tsx`:

```tsx
// 바우만 리포트(2026-06-16) — 사진 전 미리보기. 타입 히어로 → 컨셉 밴드 → 추천 루틴 → 사진 CTA.
// 디자인: 현재 웜 크림 테마(--nl-*)·ui.tsx 재사용, 새 색/이모지 금지. 밴드색은 빨강 금지(#4):
// good=세이지, normal=뮤트, watch=브론즈(긍정 프레임). severe → 피부과 권유 카드(제품 차단 §7).
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { SkinReport as SkinReportData } from "../api";
import { readReport } from "../survey/reportStash";
import { Screen, Kicker, Head, Body, Notice, PrimaryButton } from "../ui";

const LEVEL_COLOR: Record<string, string> = {
  good: "var(--nl-ok)",        // 세이지
  normal: "var(--nl-text-faint)",
  watch: "var(--nl-accent)",   // 브론즈 — 신호등 빨강 금지(#4)
};
const LEVEL_LABEL: Record<string, string> = { good: "양호", normal: "보통", watch: "주의" };

export default function SkinReport() {
  const nav = useNavigate();
  const [report] = useState<SkinReportData | null>(() => readReport());

  // 직접 진입/새로고침으로 stash 없음 → 설문부터 다시(graceful).
  useEffect(() => {
    if (!report) nav("/start", { replace: true });
  }, [report, nav]);
  if (!report) return null;

  const severe = report.safety_gate === "severe";

  return (
    <Screen>
      <div className="nl-stagger">
        <Kicker>빠른 피부 리포트</Kicker>

        {/* 타입 히어로 — 4글자 크게 + 친근한 이름 + 신뢰도 */}
        <div style={{ marginTop: 8 }}>
          <div
            style={{
              fontFamily: "var(--nl-font-display)",
              fontSize: 44,
              fontWeight: 560 as never,
              letterSpacing: "0.08em",
              color: "var(--nl-text-primary)",
            }}
          >
            {report.baumann_type}
          </div>
          <Head>{report.type_name}</Head>
        </div>

        {severe ? (
          /* 안전 게이트 severe — 제품/루틴 숨기고 피부과 권유 (§7) */
          <Notice tone="warn">
            지금은 올라온 트러블이 넓고 따가운 단계로 보여. 제품을 권하기보다,
            가까운 <b>피부과</b> 진료를 먼저 받아보길 권해. 가라앉은 다음에 다시 봐줄게.
          </Notice>
        ) : (
          <>
            {/* 컨셉 밴드 — '답변 기반' 명시(측정 아님 #4) */}
            <p style={{ fontSize: 12, color: "var(--nl-text-muted)", marginTop: 20 }}>
              네 답변 기반 — 측정값이 아니라 사진을 찍으면 더 정확해져.
            </p>
            {report.concern_bands.map((b) => (
              <div key={b.dim} style={{ marginTop: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                  <span style={{ color: "var(--nl-text-secondary)" }}>{b.label}</span>
                  <span style={{ color: LEVEL_COLOR[b.level], fontWeight: 600 }}>
                    {LEVEL_LABEL[b.level]}
                  </span>
                </div>
                <div style={{ height: 6, borderRadius: 3, background: "var(--nl-surface-2)", marginTop: 6 }}>
                  <div
                    style={{
                      width: `${b.score}%`,
                      height: "100%",
                      borderRadius: 3,
                      background: LEVEL_COLOR[b.level],
                    }}
                  />
                </div>
              </div>
            ))}

            {/* 추천 루틴 — 카테고리별 1 + edu_note */}
            <Head>추천 루틴</Head>
            {report.routine.steps.map((s) => (
              <div
                key={s.category}
                style={{
                  marginTop: 12,
                  padding: "var(--nl-card-pad)",
                  borderRadius: "var(--nl-card-radius)",
                  background: "var(--nl-surface)",
                  boxShadow: "var(--nl-shadow-card)",
                }}
              >
                <div style={{ fontSize: 11, color: "var(--nl-text-muted)" }}>
                  {s.time === "am" ? "아침" : s.time === "pm" ? "저녁" : "아침·저녁"}
                </div>
                <div style={{ fontSize: 15, fontWeight: 600, color: "var(--nl-text-primary)", marginTop: 2 }}>
                  {s.product ? s.product.name : "준비 중"}
                </div>
                {s.edu_note && (
                  <div style={{ fontSize: 13, color: "var(--nl-text-secondary)", marginTop: 4 }}>
                    {s.edu_note}
                  </div>
                )}
              </div>
            ))}
          </>
        )}

        {/* 사진 정밀화 CTA — 저신뢰면 더 강하게 권한다 */}
        <PrimaryButton onClick={() => nav("/trouble")}>
          {severe ? "그래도 사진 찍어볼래" : "사진 한 장으로 더 정확하게"}
        </PrimaryButton>
        {report.confidence === "low" && !severe && (
          <Body>지금은 답변만으로 잡은 거라, 사진을 찍으면 훨씬 정확해져.</Body>
        )}
      </div>
    </Screen>
  );
}
```

- [ ] **Step 4: App 라우트 추가**

`frontend/src/App.tsx` — (a) line 18 (`import SkinTypeTest ...`) 뒤에 추가:

```tsx
import SkinReport from "./screens/SkinReport";
```

(b) line 41 (`<Route path="/start" ...`) 뒤에 추가:

```tsx
      <Route path="/report" element={<SkinReport />} />
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `cd frontend && npx vitest run src/screens/SkinReport.test.tsx`
Expected: PASS (5 passed).

- [ ] **Step 6: 커밋**

```bash
git add frontend/src/screens/SkinReport.tsx frontend/src/screens/SkinReport.test.tsx frontend/src/App.tsx
git commit -m "feat(baumann): 리포트 화면 SkinReport + /report 라우트"
```

---

## Task 9: 전체 회귀 + 타입체크 + 빌드

**Files:** 없음(검증 전용)

- [ ] **Step 1: 프론트 전체 테스트**

Run: `cd frontend && npx vitest run`
Expected: 전부 PASS (기존 스위트 포함 — Home/IntakeSurvey 등 회귀 0).

- [ ] **Step 2: 프론트 타입체크 + 빌드**

Run: `cd frontend && npx tsc --noEmit && npm run build`
Expected: 타입 에러 0, 빌드 성공.

- [ ] **Step 3: 백엔드 전체 테스트**

Run: `cd backend && python -m pytest -q`
Expected: 전부 PASS.

- [ ] **Step 4: 마이그레이션 헤드 단일성 확인**

Run: `cd backend && python -m alembic heads`
Expected: 단일 head `0015_user_baumann_type` (main 기준; 0013 미머지 브랜치는 별개).

- [ ] **Step 5: (회귀 없으면) 최종 커밋 — 없으면 skip**

```bash
git status   # 변경 없어야 정상(앞 태스크에서 커밋 완료)
```

---

## 배포 노트 (사용자 확인 후 — 자동 실행 금지)

- prod 배포 순서: **Railway 백엔드에 `alembic upgrade head`(0015) 먼저 → 그다음 프론트(Vercel)**.
  컬럼 없이 프론트가 `/api/skin-report`를 부르면 500. (memory: task5와 동일한 마이그-선행 원칙.)
- 메인 head는 현재 0014. 0013은 미머지 브랜치(feat/product-image-url-backend) — 그 브랜치 머지 시
  `alembic merge heads` 필요(0015는 0014만 가리키므로 main 단독 upgrade는 안전).

## 비범위 재확인 (YAGNI)

- `survey_response`/`skin_profile` 전용 테이블, concern_vector 영속 — Phase 2.
- Phase 2 사진 융합 가중(w_survey/w_photo) — 미구현(seam만).
- Product concern 속성 컬럼 — 사용자가 나중에 고도화 → `concern_keyword_boost`만 교체.
- 레거시 `/skin-type`(3문항 standalone)·`SkinTypeTest` — 불변.
```
