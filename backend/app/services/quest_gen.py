"""First-quest generation (STAGE 2 step ⑤, PRD §6.1/§6.2; F4.2 routing).

generate_first_quest() creates EXACTLY ONE quest for a user's first successful scan,
deterministically (B2 — no LLM, no engine touch). F4.2 changed the routing from "always
eyebrow" to "respect the user's stated concern; eyebrow is only the DEFAULT":

  * concern named (skin / eyebrow) -> that axis is the first quest.
  * sideburn_shave / unsure / no intake -> eyebrow (the §9-A fast-win safety net), since the
    shave axis is LOCKED in v0 (concern_routing routes it to a validated fallback).
  * selfie-only (no intake) WITH scores -> the axis in the "관리 시작" band (score<55) wins,
    else eyebrow (the instant win).
  * §6.2 first-impression protection (M5): only ONE quest is created. The other axes
    surface in the UI as locked "다음에 도전" cards, never as a second open quest.

GATE ① (load-bearing): the target axis is run through concern_routing's validated-axis
allow-list AND re-checked against Axis.is_validated here, so an un-validated axis can never
become a quest even if the routing table or the inferred_axis column is edited.

Idempotent: if the user already has an OPEN quest, that one is returned unchanged (a retry
or a duplicate scan must not spawn a second quest).

C4 expiry: instant = 14 days, tracking = 6 weeks (quest model's default_expiry helper).

The quest links:
  * axis_id          -> the routed axis (the target dimension).
  * how_to_guide_id  -> that axis's inline how-to guide (PRD §7.2 inline accordion).
  * product_id       -> the rank-1 tool from product_rank (the verified starter; optional).
"""

from __future__ import annotations

from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.quest import Quest, default_expiry
from app.models.scan import Scan
from app.models.taxonomy import Axis
from app.models.user import Intake, User
from app.services.concern_routing import route_concern
from app.services.product_rank import persist_recommendations, rank_products
from newlook_engine.types import band_for_score

# Default routing when the user named no concern (the §6.2 eyebrow instant win).
DEFAULT_FIRST_QUEST_AXIS = "eyebrow"

# v0 validated axes only — the final gate ① allow-list (mirrors concern_routing /
# intake.infer_axis). An axis outside this set is NEVER eligible for a quest.
_VALIDATED_AXES = ("skin", "eyebrow")

# "관리 시작" band cutoff: a selfie-only user with a score below this gets that axis first.
_START_BAND_CUTOFF = 55

# Per-axis quest type (C4 windows) and inline how-to guide code (PRD §7.2).
_AXIS_QUEST_TYPE = {"eyebrow": "instant", "skin": "tracking"}
_AXIS_GUIDE_CODE = {"eyebrow": "eyebrow_trim_v1", "skin": "skin_routine_v1"}


# 잠금(미검증) 축의 사용자용 표시명 — '출시 알림 받기' 대상(NOTIFIABLE_AXES와 정합).
_LOCKED_AXIS_DISPLAY = {"shave": "털정리", "sideburn": "구레나룻"}


def next_locked_axis(done_axes: set[str]) -> Optional[dict]:
    """validated 축(눈썹·피부)을 모두 완료했을 때 다음 출시예정(잠금) 축 1개를 반환(아니면 None).

    홈 '오늘의 퀘스트'가 이 값으로 '이어서 하기' 대신 '출시 알림 받기'(postAxisNotify) 카드를
    띄운다. v0의 다음 축은 털정리(shave). 진짜 축 행이 없어도 되는 데모 신호(notify는 device 기준).
    """
    if not set(_VALIDATED_AXES).issubset(done_axes):
        return None
    axis = "shave"
    return {"axis": axis, "display_name": _LOCKED_AXIS_DISPLAY[axis]}


def _open_quest(session: Session, user_id: str) -> Optional[Quest]:
    return session.scalar(
        select(Quest).where(Quest.user_id == user_id, Quest.status == "open")
    )


def _axis_score(scan: Scan, axis_code: str) -> Optional[int]:
    return scan.eyebrow_score if axis_code == "eyebrow" else scan.skin_score


def _axis_obs(scan: Scan, axis_code: str) -> str:
    obs = scan.eyebrow_obs if axis_code == "eyebrow" else scan.skin_obs
    return obs or ""


def _choose_axis(scan: Scan, intake: Optional[Intake]) -> str:
    """Decide the first-quest axis (F4.2). Pure, deterministic, no LLM (B2).

    Priority: a NAMED concern (via concern_routing) wins. With no concern (selfie-only), the
    axis in the "관리 시작" band (score<55) wins; if neither/both are, eyebrow is the default
    instant win. The return is GUARANTEED validated (concern_routing clamps; the selfie-only
    branch only ever picks from _VALIDATED_AXES).
    """
    if intake is not None and intake.q1_concern:
        # A stated concern routes through the validated-axis allow-list (gate ①).
        return route_concern(intake.q1_concern)

    # 축-먼저 퍼널(핸드오프 §3): 유저가 고른 축이 inferred_axis 로 들어온다(q1_concern은 None).
    # 이걸 존중해야 피부를 골랐는데 눈썹으로 빠지는 일이 없다. validated 축일 때만.
    if intake is not None and intake.inferred_axis in _VALIDATED_AXES:
        return intake.inferred_axis

    # Selfie-only (no questionnaire): prefer the axis in the "관리 시작" band, else default.
    skin_score = scan.skin_score
    eyebrow_score = scan.eyebrow_score
    skin_low = skin_score is not None and skin_score < _START_BAND_CUTOFF
    eyebrow_low = eyebrow_score is not None and eyebrow_score < _START_BAND_CUTOFF
    if skin_low and not eyebrow_low:
        return "skin"
    # eyebrow_low (or both / neither) -> eyebrow, the instant win (§6.2 default).
    return DEFAULT_FIRST_QUEST_AXIS


def _completed_axes(session: Session, user_id: str) -> set[str]:
    """이미 '완료(done)' 퀘스트가 있는 축 코드 집합."""
    rows = session.scalars(
        select(Axis.code)
        .join(Quest, Quest.axis_id == Axis.id)
        .where(Quest.user_id == user_id, Quest.status == "done")
    )
    return set(rows)


def _rotate_axis(session: Session, user_id: str, preferred: str) -> str:
    """선호 축을 이미 완료했으면 아직 안 한 validated 축으로 회전(눈썹 완료→다음은 피부).

    모든 축을 완료했으면 선호 축 그대로(재도전 허용). 한 번에 한 퀘스트(M5)는 유지된다.
    """
    done = _completed_axes(session, user_id)
    if preferred not in done:
        return preferred
    for axis in _VALIDATED_AXES:
        if axis not in done:
            return axis
    return preferred  # 모든 축 완료 → 선호 축 재도전


def generate_first_quest(
    session: Session,
    user: User,
    scan: Scan,
    *,
    intake: Optional[Intake] = None,
) -> Optional[Quest]:
    """Create the single first quest for this user's first scan, routed by their concern.

    `intake` is the questionnaire row the user came through (None for selfie-only). It drives
    F4.2 routing; selfie-only falls back to the score/eyebrow default. Returns the existing
    open quest if one is already present (idempotent), or None if the routed axis isn't a
    seeded *validated* axis (defensive gate ① — should never happen for skin/eyebrow in v0).
    Does NOT commit; the caller owns the transaction so the scan + quest + recommendations
    land together (C3).
    """
    existing = _open_quest(session, user.id)
    if existing is not None:
        return existing

    # 눈썹·피부(validated 축)를 모두 완료했으면 재도전 퀘스트를 만들지 않는다 — '다음 영역 준비중'
    # 상태로 두어 홈이 '✓ 완료' 표시 + 다음 출시 축(next_locked)을 안내하게 한다(완료→재스캔마다
    # 무한 재도전 퀘스트가 생겨 루프가 끝나지 않던 문제 방지).
    if set(_VALIDATED_AXES).issubset(_completed_axes(session, user.id)):
        return None

    # 선호 축(인테이크/점수/기본값)을 고르되, 이미 완료한 축이면 안 한 축으로 회전 → 축 진행감.
    axis_code = _rotate_axis(session, user.id, _choose_axis(scan, intake))

    # Gate ① final clamp: only a SEEDED, is_validated axis can become a quest. If the routed
    # axis isn't validated (or isn't seeded), defensively fall back rather than leak it.
    axis = session.scalar(
        select(Axis).where(Axis.code == axis_code, Axis.is_validated.is_(True))
    )
    if axis is None and axis_code != DEFAULT_FIRST_QUEST_AXIS:
        axis_code = DEFAULT_FIRST_QUEST_AXIS
        axis = session.scalar(
            select(Axis).where(Axis.code == axis_code, Axis.is_validated.is_(True))
        )
    if axis is None or axis_code not in _VALIDATED_AXES:  # pragma: no cover - always seeded
        return None

    quest_type = _AXIS_QUEST_TYPE.get(axis_code, "instant")
    guide_code = _AXIS_GUIDE_CODE.get(axis_code)

    # Inline how-to guide (PRD §7.2). Optional FK: if the guide isn't seeded we still make
    # the quest (the UI just shows no accordion) rather than failing the whole scan.
    guide = next((g for g in axis.guides if g.code == guide_code), None) if guide_code else None

    # Rank the verified starter tools for THIS axis (deterministic, B2). The rank-1 product
    # becomes the quest's recommended tool; all kept products are persisted as Recommendation
    # rows tied to this scan + axis. The routed axis's band drives the rule lookup; the first
    # scan is never blocked by an empty catalog (graceful fallback).
    axis_score = _axis_score(scan, axis_code)
    band = band_for_score(axis_score if axis_score is not None else 0)
    products = rank_products(
        session,
        axis_code=axis_code,
        band=band,
        observations=_axis_obs(scan, axis_code),
    )
    persist_recommendations(
        session, scan_id=scan.id, axis_id=axis.id, products=products
    )

    quest = Quest(
        user_id=user.id,
        scan_id=scan.id,
        axis_id=axis.id,
        product_id=products[0].id if products else None,
        how_to_guide_id=guide.id if guide is not None else None,
        type=quest_type,
        status="open",
        expires_at=default_expiry(quest_type),
    )
    session.add(quest)
    session.flush()  # assign PK; caller commits.
    return quest
