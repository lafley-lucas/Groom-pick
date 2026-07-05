"""_product_card가 slot 카탈로그의 brand/ingredients를 노출(기존 키 불변)."""
from app.main import _product_card
from app.models.catalog import Product


def test_card_includes_brand_and_ingredients():
    p = Product(id="prod_skin_cl_o_t1", name="라곰 폼", axis="skin", category="CL-O",
                slot_id="CL-O", brand="라곰", ingredients="정제수, 글리세린",
                price_krw=24600, source_url="https://x", vendor="올리브영")
    card = _product_card(p)
    assert card["brand"] == "라곰"
    assert card["ingredients"] == "정제수, 글리세린"
    assert card["price_band"] == "₩24,600"   # 기존 동작 유지
    assert card["source_url"] == "https://x"
