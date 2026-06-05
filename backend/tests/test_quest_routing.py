"""F4.2 concern-driven first-quest routing tests.

The bug: the first quest was always eyebrow regardless of the user's stated concern. F4.2
routes the first quest by Intake.q1_concern (skin -> skin, eyebrow -> eyebrow), while the
LOCKED/un-validated concern (sideburn_shave) and "unsure" fall back to a VALIDATED axis —
an un-validated axis is NEVER surfaced as a quest (gate ① / M5).

Deterministic, no LLM (B2). Pure unit tests over the service + the routing table.
"""

from __future__ import annotations

from sqlalchemy import select

from tests.conftest import file_backed_db
from app.models.quest import Quest
from app.models.scan import Scan
from app.models.taxonomy import Axis
from app.models.user import Intake, User
from app.seed import seed
from app.services.concern_routing import (
    locked_card_for,
    offers_eyebrow_quick_win,
    route_concern,
)
from app.services.quest_gen import generate_first_quest


def _setup():
    cm = file_backed_db()
    _override, factory = cm.__enter__()
    s = factory()
    seed(s)
    user = User(device_id="dev-route")
    s.add(user)
    s.flush()
    # Both axes mid-band so the SELFIE-only fallback wouldn't pick either by score — this
    # isolates the concern routing as the sole driver.
    scan = Scan(
        user_id=user.id,
        is_face_visible=True,
        prompt_version="v",
        eyebrow_score=70,
        eyebrow_obs="라인 밖 잡털이 약간 있어요",
        skin_score=70,
        skin_obs="유분이 조금 있어요",
    )
    s.add(scan)
    s.flush()
    return cm, s, user, scan


def _intake(s, user, concern: str) -> Intake:
    intake = Intake(user_id=user.id, q1_concern=concern, q2_routine="none", q3_time="5min")
    s.add(intake)
    s.flush()
    return intake


def _axis_id(s, code: str) -> str:
    return s.scalars(select(Axis).where(Axis.code == code)).first().id


# --- routing table (pure) ---------------------------------------------------


def test_route_table_maps_real_enum_tokens():
    assert route_concern("skin") == "skin"
    assert route_concern("eyebrow") == "eyebrow"
    # sideburn_shave is LOCKED in v0 -> its validated fallback (eyebrow, consistent with
    # intake.py's eyebrow safety net + quick-win philosophy; F4.2 allows skin or eyebrow).
    assert route_concern("sideburn_shave") == "eyebrow"
    assert route_concern("unsure") == "eyebrow"
    # Unknown / None -> eyebrow safety net.
    assert route_concern("nonsense") == "eyebrow"
    assert route_concern(None) == "eyebrow"


def test_route_never_returns_unvalidated_axis():
    """Gate ①: no concern may route to shave/sideburn/nose_hair as a quest axis."""
    for concern in ("skin", "eyebrow", "sideburn_shave", "unsure", "nose_hair", None):
        assert route_concern(concern) in ("skin", "eyebrow")


def test_quick_win_and_locked_card_flags():
    # Skin = slow tracking axis -> offer the eyebrow 5-min quick-win 보조 카드 (F4.2).
    assert offers_eyebrow_quick_win("skin") is True
    assert offers_eyebrow_quick_win("eyebrow") is False
    # Locked concern surfaces the shave LockedAxisCard; validated concerns do not.
    assert locked_card_for("sideburn_shave") == "shave"
    assert locked_card_for("skin") is None
    assert locked_card_for("eyebrow") is None


# --- end-to-end through generate_first_quest --------------------------------


def test_skin_concern_routes_to_skin_quest():
    cm, s, user, scan = _setup()
    try:
        intake = _intake(s, user, "skin")
        quest = generate_first_quest(s, user, scan, intake=intake)
        assert quest is not None
        assert quest.axis_id == _axis_id(s, "skin")
        assert quest.type == "tracking"  # skin is the 4-week tracking quest (C4)
        # M5: still exactly one quest.
        assert len(s.scalars(select(Quest).where(Quest.user_id == user.id)).all()) == 1
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_eyebrow_concern_routes_to_eyebrow_quest():
    cm, s, user, scan = _setup()
    try:
        intake = _intake(s, user, "eyebrow")
        quest = generate_first_quest(s, user, scan, intake=intake)
        assert quest.axis_id == _axis_id(s, "eyebrow")
        assert quest.type == "instant"
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_sideburn_shave_concern_falls_back_to_eyebrow_and_never_unvalidated():
    """sideburn_shave is LOCKED -> quest is built on the validated fallback (eyebrow, matching
    intake's safety net), and no un-validated axis row is ever the quest's target (gate ①)."""
    cm, s, user, scan = _setup()
    try:
        intake = _intake(s, user, "sideburn_shave")
        quest = generate_first_quest(s, user, scan, intake=intake)
        eyebrow_id = _axis_id(s, "eyebrow")
        assert quest.axis_id == eyebrow_id
        # The quest's axis must be a validated, seeded axis.
        axis = s.get(Axis, quest.axis_id)
        assert axis.is_validated is True
        assert axis.code in ("skin", "eyebrow")
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_unsure_concern_routes_to_eyebrow_default():
    cm, s, user, scan = _setup()
    try:
        intake = _intake(s, user, "unsure")
        quest = generate_first_quest(s, user, scan, intake=intake)
        assert quest.axis_id == _axis_id(s, "eyebrow")
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_selfie_only_no_intake_routes_to_eyebrow_default():
    """No intake + no start-band score -> eyebrow default (the §6.2 instant win)."""
    cm, s, user, scan = _setup()
    try:
        quest = generate_first_quest(s, user, scan, intake=None)
        assert quest.axis_id == _axis_id(s, "eyebrow")
    finally:
        s.close()
        cm.__exit__(None, None, None)
