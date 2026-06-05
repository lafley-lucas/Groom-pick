"""STAGE 2 step ① data-model tests. ZERO live API calls (engine not invoked here).

Covers the completion criteria:
  * model CRUD across the core entities;
  * C3 concurrent-update consistency via optimistic locking (StaleDataError path);
  * (axis, band) -> category deterministic mapping + keyword boost + fallback;
  * Scan stores NO image bytes/base64 (#9 / A5);
  * seed loads (2 axes, face sector, guides, catalog) and is idempotent.
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, inspect, select
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401  register models on Base.metadata
from app.db import Base
from app.models.catalog import Product, Recommendation
from app.models.guide import Guide, GuideStep
from app.models.progress import RoutineCheckin
from app.models.quest import Quest, default_expiry
from app.models.scan import Scan
from app.models.taxonomy import Axis, Sector
from app.models.user import User
from app.seed import seed
from app.services.progress import ProgressConflict, ProgressService, level_for
from app.services.recommendation import categories_for


@pytest.fixture
def Session():
    """Fresh in-memory SQLite with the full schema created from metadata.

    StaticPool + a single shared connection so multiple Session objects all see the
    same in-memory database (required for the optimistic-lock concurrency test).
    """
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    yield sessionmaker(bind=engine, future=True, expire_on_commit=False)
    engine.dispose()


def _make_user(s, device="dev-1") -> User:
    u = User(device_id=device, entry_mode="unsure", entry_path="selfie")
    s.add(u)
    s.commit()
    return u


# --- CRUD ---------------------------------------------------------------


def test_user_and_scan_crud(Session):
    s = Session()
    u = _make_user(s)

    scan = Scan(
        user_id=u.id,
        is_face_visible=True,
        prompt_version="v2.2.0",
        eyebrow_score=60,
        eyebrow_obs="라인 밖 잡털",
        skin_score=50,
        skin_obs="약간의 붉은기",
    )
    s.add(scan)
    s.commit()

    loaded = s.scalar(select(Scan).where(Scan.id == scan.id))
    assert loaded is not None
    assert loaded.user_id == u.id
    assert loaded.prompt_version == "v2.2.0"
    # nullable engine-absent fields default to None, not 0/empty
    assert loaded.eyebrow_confidence is None
    assert loaded.eyebrow_signals is None


def test_scan_never_stores_image_bytes(Session):
    """#9 / A5: there must be no column that can hold the selfie payload."""
    cols = {c.name for c in inspect(Scan).columns}
    forbidden = {"image", "image_b64", "image_bytes", "image_data", "photo", "selfie"}
    assert cols.isdisjoint(forbidden), f"image-bearing column present: {cols & forbidden}"
    # image_ref exists only as a nullable non-payload reference slot.
    assert "image_ref" in cols


def test_product_has_no_ad_weight_column():
    """#5: no ad/sponsorship/paid-rank column may exist on Product or Recommendation."""
    banned = {"ad_weight", "sponsored", "is_sponsored", "paid_rank", "promotion", "bid"}
    prod_cols = {c.name for c in inspect(Product).columns}
    reco_cols = {c.name for c in inspect(Recommendation).columns}
    assert prod_cols.isdisjoint(banned)
    assert reco_cols.isdisjoint(banned)
    # §7.3: price_band present, exact-price column absent.
    assert "price_band" in prod_cols
    assert "price" not in prod_cols


def test_guide_has_no_external_embed_column():
    """#7: guides are first-party text; no external embed/video url field."""
    banned = {"embed_url", "video_url", "youtube_url", "external_url", "iframe"}
    g = {c.name for c in inspect(Guide).columns}
    st = {c.name for c in inspect(GuideStep).columns}
    assert g.isdisjoint(banned)
    assert st.isdisjoint(banned)


def test_quest_expiry_windows():
    """C4: instant=14d, tracking=6w."""
    from datetime import datetime, timezone

    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    assert (default_expiry("instant", from_time=base) - base).days == 14
    assert (default_expiry("tracking", from_time=base) - base).days == 42
    with pytest.raises(ValueError):
        default_expiry("bogus")


# --- seed ---------------------------------------------------------------


def test_seed_loads_v0_reference_data(Session):
    s = Session()
    counts = seed(s)
    assert counts == {"sectors": 1, "axes": 2, "guides": 2, "products": 7}

    # Only 'face' sector; only skin + eyebrow axes, both validated.
    sectors = s.scalars(select(Sector)).all()
    assert {sec.code for sec in sectors} == {"face"}
    axes = s.scalars(select(Axis)).all()
    assert {a.code for a in axes} == {"skin", "eyebrow"}
    assert all(a.is_validated for a in axes)
    # sideburn/shave/nose_hair structurally allowed but NOT seeded.
    assert "sideburn" not in {a.code for a in axes}

    # eyebrow guide is the full 6-step critical path.
    eyebrow_guide = s.scalar(select(Guide).where(Guide.code == "eyebrow_trim_v1"))
    assert len(eyebrow_guide.steps) == 6


def test_seed_is_idempotent(Session):
    s = Session()
    seed(s)
    seed(s)  # re-run must not duplicate
    assert len(s.scalars(select(Sector)).all()) == 1
    assert len(s.scalars(select(Axis)).all()) == 2
    assert len(s.scalars(select(Product)).all()) == 7
    assert len(s.scalars(select(GuideStep)).all()) == 6 + 4  # eyebrow 6 + skin 4


# --- recommendation determinism ----------------------------------------


def test_reco_mapping_is_deterministic_and_band_aware():
    a = categories_for("skin", "start")
    b = categories_for("skin", "start")
    assert a == b == ["soothing", "gentle_cleanser"]
    # different band -> different base mapping
    assert categories_for("skin", "well_groomed") == ["sunscreen"]


def test_reco_keyword_boost_promotes_category():
    # "붉" keyword should pull soothing to front (already first here) and oily should
    # promote oil_control ahead of the base list.
    out = categories_for("skin", "ongoing", observations="번들거리는 유분이 많아요")
    assert out[0] == "oil_control"
    assert "soothing" in out  # base still present


def test_reco_graceful_fallback_unknown_axis():
    # Unseeded/unknown axis -> empty (caller falls back), never raises.
    assert categories_for("sideburn", "start") == []
    # no keywords -> base only
    assert categories_for("eyebrow", "start") == ["trimmer"]


# --- C3 progress + optimistic lock -------------------------------------


def test_level_for_pure_function():
    assert level_for(0, 0) == 1
    assert level_for(100, 0) == 2
    assert level_for(0, 2) == 2  # 2 quests * 50xp = 100 -> +1


def test_progress_single_transaction_updates(Session):
    s = Session()
    u = _make_user(s)
    svc = ProgressService(s)

    svc.record_scan(u, total_score=72)
    assert u.total_score == 72
    assert u.last_scan_at is not None

    svc.record_checkin(u, checkin_type="wash")
    assert u.total_xp == 10
    assert u.streak_days == 1

    q = Quest(user_id=u.id, axis_id="x", type="instant", status="open")
    # axis_id FK is RESTRICT; seed an axis so the quest is valid.
    seed(s)
    axis = s.scalar(select(Axis).where(Axis.code == "eyebrow"))
    q.axis_id = axis.id
    s.add(q)
    s.commit()

    svc.complete_quest(u, q)
    assert q.status == "done"
    assert u.total_xp == 60  # 10 checkin + 50 quest
    assert u.level == level_for(u.total_xp, 1)


def test_complete_quest_is_idempotent(Session):
    s = Session()
    u = _make_user(s)
    seed(s)
    axis = s.scalar(select(Axis).where(Axis.code == "eyebrow"))
    q = Quest(user_id=u.id, axis_id=axis.id, type="instant", status="open")
    s.add(q)
    s.commit()

    svc = ProgressService(s)
    svc.complete_quest(u, q)
    svc.complete_quest(u, q)  # second call must award nothing
    assert u.total_xp == 50


def test_optimistic_lock_detects_concurrent_update(Session):
    """C3: two sessions load the same User; the stale writer must be rejected."""
    s_setup = Session()
    u = _make_user(s_setup, device="race")
    user_id = u.id

    s1 = Session()
    s2 = Session()
    u1 = s1.scalar(select(User).where(User.id == user_id))
    u2 = s2.scalar(select(User).where(User.id == user_id))
    assert u1.version_id == u2.version_id  # same starting version

    # Writer 1 commits first -> version bumps.
    ProgressService(s1).record_checkin(u1, checkin_type="wash")

    # Writer 2 holds the stale version; its commit must raise ProgressConflict.
    with pytest.raises(ProgressConflict):
        ProgressService(s2).record_checkin(u2, checkin_type="toner")

    # State is consistent: only the first writer's XP landed.
    s3 = Session()
    fresh = s3.scalar(select(User).where(User.id == user_id))
    assert fresh.total_xp == 10
    assert fresh.streak_days == 1


def test_routine_checkin_streak_resets_on_gap(Session):
    from datetime import timedelta

    s = Session()
    u = _make_user(s)
    svc = ProgressService(s)
    svc.record_checkin(u, checkin_type="wash")
    assert u.streak_days == 1

    # Simulate a 2-day gap by backdating last_checkin_at.
    u.last_checkin_at = u.last_checkin_at - timedelta(days=3)
    s.commit()
    svc.record_checkin(u, checkin_type="toner")
    assert u.streak_days == 1  # reset, not continued


def test_recommendation_crud_with_rank(Session):
    s = Session()
    u = _make_user(s)
    seed(s)
    axis = s.scalar(select(Axis).where(Axis.code == "skin"))
    product = s.scalar(select(Product).where(Product.category == "soothing"))
    scan = Scan(user_id=u.id, is_face_visible=True, prompt_version="v2.2.0")
    s.add(scan)
    s.commit()

    reco = Recommendation(scan_id=scan.id, axis_id=axis.id, product_id=product.id, rank=1)
    s.add(reco)
    s.commit()
    loaded = s.scalar(select(Recommendation).where(Recommendation.id == reco.id))
    assert loaded.rank == 1
    assert loaded.product.category == "soothing"


def test_intake_and_routine_checkin_models(Session):
    from app.models.user import Intake

    s = Session()
    u = _make_user(s)
    intake = Intake(user_id=u.id, q1_concern="모르겠다", inferred_axis="eyebrow")
    s.add(intake)
    s.commit()
    assert intake.converted_to_selfie is False

    ci = RoutineCheckin(user_id=u.id, type="wash", xp_awarded=10)
    s.add(ci)
    s.commit()
    assert s.scalar(select(RoutineCheckin).where(RoutineCheckin.id == ci.id)) is not None


def test_fk_restrict_blocks_deleting_referenced_sector(Session):
    """SQLite FK enforcement (PRAGMA foreign_keys=ON, db.py) must make
    ondelete=RESTRICT real: a Sector that still has axes cannot be deleted.
    Without the pragma SQLite silently allows it — false confidence vs Postgres.
    """
    from sqlalchemy.exc import IntegrityError

    s = Session()
    seed(s)  # creates the 'face' sector + skin/eyebrow axes referencing it
    sector = s.scalar(select(Sector).where(Sector.code == "face"))
    assert sector is not None
    s.delete(sector)
    with pytest.raises(IntegrityError):
        s.commit()
