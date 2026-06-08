"""BUG1 + BUG2 regression: skin-step → catalog category aliasing and ₩-price display.

BUG1: the skin PLAN steps use the SKIN_CATEGORIES vocabulary (cleansing/moisture/suncream),
  but the product catalog stores gentle_cleanser/moisturizer/sunscreen. Without the alias,
  three skin steps resolved to ZERO products ("준비중"). The alias must bridge them so a
  cleansing step finds a gentle_cleanser product.
BUG2: legacy rows kept a coarse-band WORD ("mid") in price_band; the card must show the
  actual price derived from price_krw ("₩15,000"), never the raw band word.
"""

from __future__ import annotations

import pytest

from tests.conftest import file_backed_db
from app import main as M
from app.models.catalog import Product


@pytest.fixture
def session():
    with file_backed_db() as (_override, factory):
        s = factory()
        try:
            yield s
        finally:
            s.close()


def _add_skin_product(s, *, category, name, price_krw, price_band="mid"):
    p = Product(
        name=name,
        axis="skin",
        category=category,
        tier="T1",
        price_band=price_band,  # legacy band WORD on purpose (BUG2 input)
        price_krw=price_krw,
        is_starter=True,
        edu_note="왜 골랐는지 한 줄(노출 슬롯 필수).",
    )
    s.add(p)
    s.flush()
    return p


@pytest.mark.parametrize(
    "step_category, catalog_category",
    [
        ("cleansing", "gentle_cleanser"),
        ("moisture", "moisturizer"),
        ("suncream", "sunscreen"),
    ],
)
def test_skin_step_category_alias_resolves_products(session, step_category, catalog_category):
    """BUG1: a skin-step category whose vocabulary differs from the catalog still resolves."""
    _add_skin_product(session, category=catalog_category, name=f"테스트-{catalog_category}", price_krw=15000)

    primary, _alt, _rest = M._resolve_skin_products(session, step_category)

    assert primary is not None, f"{step_category} should resolve via alias to {catalog_category}"
    assert primary["category"] == catalog_category


def test_same_vocabulary_categories_still_resolve(session):
    """soothing/spot_bha share the vocabulary — they must keep working (no alias needed)."""
    _add_skin_product(session, category="soothing", name="테스트-진정", price_krw=27480)
    primary, _alt, _rest = M._resolve_skin_products(session, "soothing")
    assert primary is not None
    assert primary["category"] == "soothing"


def test_price_band_shows_won_amount_not_band_word(session):
    """BUG2: the card's price_band is the ₩ display price from price_krw, not 'mid'/'budget'."""
    p = _add_skin_product(session, category="gentle_cleanser", name="테스트-클렌저", price_krw=15000)
    card = M._product_card(p)
    assert card["price_band"] == "₩15,000"
    assert card["price_band"] not in ("mid", "budget", "premium")


def test_price_band_falls_back_when_no_krw(session):
    """No numeric price → keep whatever price_band string exists (no crash, no '₩None')."""
    p = Product(
        name="가격미정 제품",
        axis="skin",
        category="soothing",
        tier="T1",
        price_band="mid",
        price_krw=None,
        is_starter=True,
        edu_note="노출 슬롯 필수.",
    )
    session.add(p)
    session.flush()
    card = M._product_card(p)
    assert card["price_band"] == "mid"  # graceful fallback, no ₩ fabricated
