"""Unit tests for product_rank.rank_products / persist_recommendations (⑤, §7.1).

Pure-DB + deterministic. We seed reference data into the file-backed SQLite, then assert:
  * determinism (same input -> same output, including stable tiebreak ordering),
  * the <=2 cap,
  * graceful empty-list fallback for an unknown axis / empty category,
  * Recommendation rows persist with rank 1..N,
  * is_starter > rating ordering within a category.

#5 is enforced structurally (no ad-weight column exists); here we also confirm ranking
uses ONLY is_starter + rating (a non-starter with a higher rating must still sort below a
starter).
"""

from __future__ import annotations

from sqlalchemy import select

from tests.conftest import file_backed_db
from app.models.catalog import Product, Recommendation
from app.models.scan import Scan
from app.models.taxonomy import Axis
from app.models.user import User
from app.seed import seed
from app.services.product_rank import (
    MAX_PRODUCTS,
    _sort_key,
    persist_recommendations,
    rank_products,
)


def _session_with_seed():
    """Open a file-backed DB + seed reference data. Returns (ctx_manager, session)."""
    cm = file_backed_db()
    _override, factory = cm.__enter__()
    s = factory()
    seed(s)
    return cm, s


def test_rank_is_deterministic_and_capped():
    cm, s = _session_with_seed()
    try:
        # skin/start base = [soothing, gentle_cleanser]; each has a starter product.
        first = [p.id for p in rank_products(s, axis_code="skin", band="start")]
        second = [p.id for p in rank_products(s, axis_code="skin", band="start")]
        assert first == second  # determinism
        assert len(first) <= MAX_PRODUCTS == 2
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_unknown_axis_returns_empty_list():
    cm, s = _session_with_seed()
    try:
        assert rank_products(s, axis_code="not_an_axis", band="start") == []
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_empty_category_falls_back_gracefully():
    """A band whose categories have no stocked product yields zero — never raises."""
    cm, s = _session_with_seed()
    try:
        # Remove all 'trimmer' products so eyebrow (base=[trimmer]) has nothing to rank.
        for p in list(s.scalars(select(Product).where(Product.category == "trimmer"))):
            s.delete(p)
        s.flush()
        assert rank_products(s, axis_code="eyebrow", band="start") == []
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_starter_outranks_higher_rated_nonstarter():
    """#5: ordering is is_starter first, THEN rating — a higher-rated non-starter loses."""
    cm, s = _session_with_seed()
    try:
        s.add(Product(name="고평점 비스타터", category="zzz_test", price_band="mid",
                      rating=5.0, is_starter=False))
        s.add(Product(name="스타터", category="zzz_test", price_band="budget",
                      rating=4.0, is_starter=True))
        s.flush()
        rows = list(s.scalars(select(Product).where(Product.category == "zzz_test")))
        ordered = sorted(rows, key=_sort_key)
        assert ordered[0].is_starter is True  # starter wins despite lower rating
        assert ordered[1].is_starter is False
    finally:
        s.close()
        cm.__exit__(None, None, None)


def test_persist_recommendations_writes_ranked_rows():
    cm, s = _session_with_seed()
    try:
        axis = s.scalars(select(Axis).where(Axis.code == "skin")).first()
        user = User(device_id="dev-reco")
        s.add(user)
        s.flush()
        scan = Scan(user_id=user.id, is_face_visible=True, prompt_version="v")
        s.add(scan)
        s.flush()

        products = rank_products(s, axis_code="skin", band="start")
        assert products  # catalog stocks the skin/start categories
        recos = persist_recommendations(s, scan_id=scan.id, axis_id=axis.id, products=products)

        # ranks are 1..N in product order, one row per product, no duplicates.
        assert [r.rank for r in recos] == list(range(1, len(products) + 1))
        persisted = s.scalars(
            select(Recommendation).where(Recommendation.scan_id == scan.id)
        ).all()
        assert len(persisted) == len(products)
    finally:
        s.close()
        cm.__exit__(None, None, None)
