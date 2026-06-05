"""Product ranking + Recommendation persistence (STAGE 2 step ⑤, §7.1).

Deterministic, O(1), NO second LLM call (B2). The whole pipeline is pure DB + sorting:

  1. categories_for(axis, band, observations)  -> ordered category list (recommendation.py,
     a JSON rule table — the only "signal -> category" authority).
  2. For each category in that order, pull the seeded Products in that category and append
     them, sorted within the category by (is_starter desc, rating desc, name asc).
  3. De-duplicate across categories and CAP the result at TWO products (decision: keep the
     decision burden low — two verified items, not a wall of choices).
  4. Persist a Recommendation row per kept product (rank 1..N) tied to (scan, axis).

CONSTRAINT #5 (load-bearing): the ONLY ordering inputs are is_starter and rating — there
is no sponsored / ad-weight / paid-rank column to read, so ranking can never become
pay-to-play. The catalog is "verified items only" and trust is the moat.

Graceful fallback: an un-validated/unknown axis or a category with no stocked product
yields fewer (or zero) products and NEVER raises — recommendations are a bonus, not a
gate. The catalog is seeded so every rule-referenced category has >=1 product, but this
function still degrades cleanly if that ever drifts.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.catalog import Product, Recommendation
from app.services.recommendation import categories_for

# Decision: cap at two verified items to minimise choice paralysis for beginners.
MAX_PRODUCTS = 2


def _sort_key(p: Product) -> tuple[int, float, str]:
    """Within a category: starters first, then higher rating, then stable by name.

    is_starter -> 0 for starters (so they sort first under ascending tuple order); rating
    is negated so the highest rating sorts first. name is the final tiebreak for full
    determinism (two products with identical starter flag + rating must order the same way
    on every call — required by the determinism test).
    """
    return (0 if p.is_starter else 1, -(p.rating or 0.0), p.name)


def rank_products(
    session: Session,
    *,
    axis_code: str,
    band: str,
    observations: str = "",
) -> list[Product]:
    """Return up to MAX_PRODUCTS products for (axis, band), ranked deterministically.

    Pure read + in-memory sort; does not write or commit. Returns [] (never raises) when
    the axis is unknown or no category has a stocked product (graceful fallback, B2).
    """
    categories = categories_for(axis_code, band, observations=observations)
    if not categories:
        return []

    ranked: list[Product] = []
    seen: set[str] = set()
    for category in categories:
        rows = list(
            session.scalars(select(Product).where(Product.category == category))
        )
        for product in sorted(rows, key=_sort_key):
            if product.id in seen:
                continue
            seen.add(product.id)
            ranked.append(product)
            if len(ranked) >= MAX_PRODUCTS:
                return ranked
    return ranked


def persist_recommendations(
    session: Session,
    *,
    scan_id: str,
    axis_id: str,
    products: list[Product],
) -> list[Recommendation]:
    """Write one Recommendation row per product (rank 1..N), tied to (scan, axis).

    rank is the deterministic order from rank_products (1 = top). Never bid-driven (#5).
    Flushes (assigns PKs) but does NOT commit — the caller owns the transaction boundary
    so the scan, quest, and recommendations land in one unit (C3 consistency).
    """
    recos: list[Recommendation] = []
    for i, product in enumerate(products, start=1):
        reco = Recommendation(
            scan_id=scan_id,
            axis_id=axis_id,
            product_id=product.id,
            rank=i,
        )
        session.add(reco)
        recos.append(reco)
    if recos:
        session.flush()
    return recos
