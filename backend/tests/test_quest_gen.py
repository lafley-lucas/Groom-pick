"""Unit tests for quest_gen.generate_first_quest (⑤, PRD §6.1/§6.2; F4.2 routing).

Deterministic, no LLM, no engine touch (B2). Asserts the F4.2 routing + idempotency:
  * exactly ONE quest is created (M5 — other axes are locked UI cards, not quests),
  * selfie-only (no intake): the axis in the "관리 시작" band (score<55) wins, else eyebrow,
  * instant expiry is ~14 days (C4) for the eyebrow instant quest,
  * it links the axis guide + a recommended tool,
  * a second call returns the SAME quest (idempotent — no duplicate, no double quest).

Concern-driven routing (intake) lives in test_quest_routing.py.
"""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from tests.conftest import file_backed_db
from app.models._mixins import utcnow
from app.models.quest import Quest
from app.models.scan import Scan
from app.models.taxonomy import Axis
from app.models.user import User
from app.seed import seed
from app.services.quest_gen import generate_first_quest


def _setup():
    cm = file_backed_db()
    _override, factory = cm.__enter__()
    s = factory()
    seed(s)
    user = User(device_id="dev-quest")
    s.add(user)
    s.flush()
    # A first scan with an eyebrow score that is NOT in the eyebrow base band edge cases.
    scan = Scan(
        user_id=user.id,
        is_face_visible=True,
        prompt_version="v",
        eyebrow_score=70,
        eyebrow_obs="라인 밖 잡털이 약간 있어요",
        skin_score=60,
    )
    s.add(scan)
    s.flush()
    return cm, s, user, scan


def test_creates_exactly_one_eyebrow_instant_quest():
    cm, s, user, scan = _setup()
    try:
        quest = generate_first_quest(s, user, scan)
        assert quest is not None

        eyebrow = s.scalars(select(Axis).where(Axis.code == "eyebrow")).first()
        assert quest.axis_id == eyebrow.id          # §6.2 always eyebrow
        assert quest.type == "instant"              # instant win
        assert quest.status == "open"

        # M5: exactly ONE quest exists for this user.
        all_quests = s.scalars(select(Quest).where(Quest.user_id == user.id)).all()
        assert len(all_quests) == 1
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_selfie_only_routes_to_start_band_axis():
    """F4.2 selfie-only (no intake): the axis in the 관리 시작 band (score<55) wins.

    Here eyebrow is well-groomed (90) and skin is in the start band (10) -> first quest = skin
    (the change from the old 'always eyebrow'). Concern routing is separate (test_quest_routing).
    """
    cm, s, user, scan = _setup()
    try:
        scan.eyebrow_score = 90  # eyebrow already great (not start band)
        scan.skin_score = 10     # skin in the 관리 시작 band (<55)
        s.flush()
        quest = generate_first_quest(s, user, scan)  # no intake -> selfie-only routing
        skin = s.scalars(select(Axis).where(Axis.code == "skin")).first()
        assert quest.axis_id == skin.id
        assert quest.type == "tracking"  # skin is the 4-week tracking quest
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_selfie_only_defaults_to_eyebrow_when_no_start_band():
    """F4.2: when neither axis is in the start band (both >=55), eyebrow is the default win."""
    cm, s, user, scan = _setup()
    try:
        scan.eyebrow_score = 70
        scan.skin_score = 70
        s.flush()
        quest = generate_first_quest(s, user, scan)
        eyebrow = s.scalars(select(Axis).where(Axis.code == "eyebrow")).first()
        assert quest.axis_id == eyebrow.id
        assert quest.type == "instant"
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_instant_expiry_is_14_days():
    cm, s, user, scan = _setup()
    try:
        quest = generate_first_quest(s, user, scan)
        assert quest.expires_at is not None
        delta = quest.expires_at - utcnow()
        # 14 days, within a generous tolerance for the few seconds of test runtime.
        assert timedelta(days=13, hours=23) < delta <= timedelta(days=14)
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_quest_links_guide_and_product():
    cm, s, user, scan = _setup()
    try:
        quest = generate_first_quest(s, user, scan)
        # Eyebrow guide is seeded (eyebrow_trim_v1) and a trimmer starter is stocked.
        assert quest.how_to_guide_id is not None
        assert quest.product_id is not None
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_generate_is_idempotent():
    cm, s, user, scan = _setup()
    try:
        first = generate_first_quest(s, user, scan)
        second = generate_first_quest(s, user, scan)
        assert first.id == second.id  # same quest, not a new one
        all_quests = s.scalars(select(Quest).where(Quest.user_id == user.id)).all()
        assert len(all_quests) == 1
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_inferred_axis_skin_is_honored():
    # 축-먼저 퍼널: inferred_axis=skin(q1_concern 없음)이면 첫 퀘스트는 피부.
    cm, s, user, scan = _setup()
    try:
        from app.models.user import Intake

        intake = Intake(user_id=user.id, inferred_axis="skin", entry_choice="products")
        s.add(intake)
        s.flush()
        quest = generate_first_quest(s, user, scan, intake=intake)
        skin = s.scalars(select(Axis).where(Axis.code == "skin")).first()
        assert quest is not None and quest.axis_id == skin.id
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_rotates_to_skin_after_eyebrow_done():
    # 눈썹 퀘스트 완료 후 다시 생성하면 안 한 축(피부)으로 회전한다.
    cm, s, user, scan = _setup()
    try:
        eyebrow = s.scalars(select(Axis).where(Axis.code == "eyebrow")).first()
        skin = s.scalars(select(Axis).where(Axis.code == "skin")).first()

        q1 = generate_first_quest(s, user, scan)
        assert q1.axis_id == eyebrow.id
        q1.status = "done"  # 완료 처리
        s.flush()

        scan2 = Scan(
            user_id=user.id, is_face_visible=True, prompt_version="v",
            eyebrow_score=70, skin_score=60,
        )
        s.add(scan2)
        s.flush()
        q2 = generate_first_quest(s, user, scan2)
        assert q2 is not None and q2.id != q1.id
        assert q2.axis_id == skin.id  # 눈썹 완료했으니 피부로 회전
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_no_request_after_all_validated_axes_done():
    """눈썹·피부를 모두 완료하면 재스캔해도 재도전 퀘스트를 만들지 않는다(=None) — '다음 영역 준비중'.

    이게 없으면 완료→재스캔마다 _rotate_axis가 선호 축을 재도전 퀘스트로 무한 생성해 홈이 영영
    '이어서 하기'에 머물고, next_locked('다음 퀘스트를 준비중이에요!') 상태에 도달하지 못한다.
    """
    cm, s, user, scan = _setup()
    try:
        skin = s.scalars(select(Axis).where(Axis.code == "skin")).first()

        q1 = generate_first_quest(s, user, scan)  # 눈썹
        q1.status = "done"
        s.flush()

        scan2 = Scan(
            user_id=user.id, is_face_visible=True, prompt_version="v",
            eyebrow_score=72, skin_score=60,
        )
        s.add(scan2)
        s.flush()
        q2 = generate_first_quest(s, user, scan2)  # 피부로 회전
        assert q2 is not None and q2.axis_id == skin.id
        q2.status = "done"
        s.flush()

        scan3 = Scan(
            user_id=user.id, is_face_visible=True, prompt_version="v",
            eyebrow_score=75, skin_score=78,
        )
        s.add(scan3)
        s.flush()
        q3 = generate_first_quest(s, user, scan3)
        assert q3 is None  # 모든 validated 축 완료 → 재도전 퀘스트 없음
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_next_locked_axis_after_validated_done():
    """눈썹·피부를 모두 완료하면 다음 출시예정(잠금) 축=털정리(shave), 아니면 None."""
    from app.services.quest_gen import next_locked_axis

    assert next_locked_axis(set()) is None
    assert next_locked_axis({"eyebrow"}) is None
    assert next_locked_axis({"skin"}) is None
    assert next_locked_axis({"eyebrow", "skin"}) == {"axis": "shave", "display_name": "털정리"}
