"""Idempotent seed loader for the master/reference data (STAGE 2 step ①).

Seeds, per the v0 scope decisions:
  * Sector: 'face' only.
  * Axis: skin + eyebrow ONLY, both is_validated=True. sideburn/shave/nose_hair are
    intentionally NOT seeded (structure exists; gate ① keeps them off the result screen).
  * Guide: eyebrow critical-path 6-step (PRD §7.2) + skin routine. Bodies are first-party
    PLACEHOLDER copy (final copy is a separate task) — never an external embed (#7).
  * Product: a few hand-curated starter placeholders, price_band only (§7.3), NO ad
    weight (#5). Every category referenced by recommendation_rules.json (base + keyword
    boosts) has >=1 starter row here, so a matched rule never resolves to an empty list.

Run:  python -m app.seed       (idempotent — safe to re-run; upserts by natural key)
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models.catalog import Product
from app.models.guide import Guide, GuideStep
from app.models.taxonomy import Axis, Sector

# --- reference data ------------------------------------------------------

SECTORS = [{"code": "face", "display_name": "얼굴"}]

# Only validated v0 axes are seeded. sideburn/shave/nose_hair are deliberately absent.
AXES = [
    {"code": "skin", "display_name": "피부", "is_validated": True, "score_weight": 1.0},
    {"code": "eyebrow", "display_name": "눈썹", "is_validated": True, "score_weight": 1.0},
]

# 인라인 가이드 본문 (§7.2). 1인칭·더하기 톤(#4), 첫인칭 콘텐츠만(#7). 진단/단정 금지(#8).
EYEBROW_STEPS = [
    ("타이밍", "샤워 후 털이 부드럽게 불었을 때 정리하면 자극이 적고 잘 잘려요. 마른 상태보다 당김이 덜해요."),
    ("경계선 찾기", "눈썹의 자연스러운 위·아래 라인을 먼저 눈으로 확인하세요. 원래 모양을 살리는 게 핵심—새로 그리지 말고 '정리'만 해요."),
    ("위로 빗기", "스크류 브러시로 눈썹을 위로 빗어 길이를 드러내요. 그래야 어떤 털이 긴지 보이고, 과하게 자르는 걸 막아줘요."),
    ("삐친 긴 털만", "라인 밖으로 튀어나온 긴 털만 끝을 살짝 정리해요. 한 번에 많이 말고, 빗어 올린 상태에서 삐져나온 것만."),
    ("미간 잡털", "미간(눈썹 사이) 잡털을 제거하면 인상이 또렷해져요. 눈썹칼이나 족집게로 한두 가닥씩."),
    ("멈춤", "과하게 밀지 말고 여기서 멈추세요. 눈썹은 한 번 밀면 2~3주 기다려야 해요. 정리는 빼기가 아니라 더하기—덜 건드릴수록 자연스러워요."),
]

SKIN_STEPS = [
    ("세안", "약산성 클렌저로 아침·저녁 부드럽게. 너무 자주·세게 씻으면 오히려 장벽이 무너져 더 예민해져요. 미온수로 30초, 문지르지 말고 거품으로 굴리듯 씻어요."),
    ("토너", "수분 결을 정돈하는 단계예요. 왜 쓰는지: 세안 직후 비어버린 수분을 바로 채워 다음 단계 흡수를 돕고 당김을 줄여줘요. 손바닥으로 가볍게 눌러 흡수시키면 충분해요. (부담되면 건너뛰어도 괜찮아요)"),
    ("수분크림", "토너로 채운 수분을 가둬 마무리하는 단계. 왜 쓰는지: 수분이 날아가기 전에 유·수분 막을 덮어 하루 종일 촉촉함과 장벽을 지켜줘요. 세안·토너 다음에 한 층 얇게 펴 바르고 가볍게 두드려 흡수시켜요. 당김 없이 촉촉하면 적정량—끈적이면 다음날 양을 줄여요. 아침·저녁 모두."),
    ("왜 4주?", "피부 턴오버(낡은 세포가 새 세포로 바뀌는 주기)가 약 4주라 변화는 천천히 쌓여요. 점수가 그대로 보여도 꾸준함이 답—4주 뒤 전/후로 확인해요."),
]

GUIDES = [
    {
        "axis_code": "eyebrow",
        "code": "eyebrow_trim_v1",
        "title": "눈썹 정리 6단계",
        "steps": EYEBROW_STEPS,
    },
    {
        "axis_code": "skin",
        "code": "skin_routine_v1",
        "title": "기초 피부 루틴",
        "steps": SKIN_STEPS,
    },
]

# Hand-curated catalog. SOURCE: newlook_product_scoring.xlsx '확정카탈로그' sheet (mj 직접
# 채점, 크롤링 ❌, 플랫폼 표시값 수기 확인). One verified T1 per category — the curation
# goal is "실패 안 하는 안전한 디폴트", not differential picks (the moat is the loop + guide
# + 1st-party data, not the product list).
#
# §7.3: price_band ONLY — the sheet's ₩ figures are mapped to a coarse band and the exact
#   KRW value is intentionally NOT stored (stale prices break trust; real price lives behind
#   the buy link). Band rule: <=10,000 budget / 10,001–20,000 mid / >20,000 premium.
# #5: NO ad/sponsorship weight anywhere; ranking reads only is_starter + rating.
# source_url: left NULL — the sheet records a sales channel (올리브영/쿠팡), not a stable URL;
#   no real link is fabricated.
#
# Category mapping (sheet -> recommendation_rules.json code category):
#   눈썹/trimmer -> trimmer | cleansing -> gentle_cleanser | soothing -> soothing
#   spot_bha -> spot_bha | moisture -> moisturizer | suncream -> sunscreen
#   sunstick  -> sunscreen (is_starter=False): the sheet treats 선크림(base)+선스틱(덧바름) as a
#             COMBO, not alternatives. Folding the stick into `sunscreen` as a non-starter
#             surfaces it as the 2nd item for the well_groomed band (base=[sunscreen]),
#             where reapply matters — and never ahead of the base suncream (is_starter wins).
#
# oil_control: the curated sheet deliberately scopes 5 skin categories and does NOT stock a
#   standalone sebum product. recommendation_rules.json keeps the 'oil_control' keyword_boost
#   (유분/번들 -> oil_control), so an oily-skin signal promotes a category with no product and
#   GRACEFULLY falls through to the safe base default (cleanser/soothing/sunscreen) — which is
#   the correct beginner advice anyway. Documented, not silent: revisit if a sebum SKU is added.
PRODUCTS = [
    {
        "name": "올리브영 접이식 와이드눈썹칼",
        "category": "trimmer",
        "price_band": "budget",
        "rating": None,
        "is_starter": True,
        "edu_note": (
            "눈썹칼은 주 1~2회, 결 방향(위→아래)으로 살살. 피부에 평평히 눕혀 각도 10도. "
            "처음이면 눈썹 아래 잔털부터. 와이드날은 면 정리에 좋아요."
        ),
    },
    {
        "name": "라운드랩 1025 독도 클렌저",
        "category": "gentle_cleanser",
        "price_band": "mid",
        "rating": 4.8,
        "is_starter": True,
        "edu_note": (
            "약산성(pH 6.5)이라 세안 후 당기지 않고 장벽을 지켜줘요. 히알루론산·판테놀로 수분도 챙김. "
            "'강하게 씻기'보다 '순하게 매일'이 핵심. 미온수로 거품 내서 30초 굴리듯, 문지르지 마세요."
        ),
    },
    {
        "name": "닥터지 레드 블레미쉬 시카 수딩크림",
        "category": "soothing",
        "price_band": "premium",
        "rating": 4.5,
        "is_starter": True,
        "edu_note": (
            "붉은기는 장벽이 흔들렸다는 신호. 시카(병풀)+판테놀이 진정·회복을 도와줘요. "
            "세안→토너 다음에 가볍게 한 층, 하루 2번 일주일이면 차이가 느껴짐. 산·레티놀과 병용은 피하세요."
        ),
    },
    {
        "name": "닥터자르트 컨트롤에이 티트리먼트 수딩스팟",
        "category": "spot_bha",
        "price_band": "budget",
        "rating": 4.5,
        "is_starter": True,
        "edu_note": (
            "올라온 좁쌀·작은 트러블에 면봉으로 자국에만 콕콕. 전체 도포는 하지 마세요. "
            "티트리·시카 베이스라 자극이 낮음. 밤 기초 마지막 단계에 사용, 다음날 아침 자외선차단 필수. "
            "짜거나 뜯지 말 것 — 흉터를 줄이는 핵심이에요."
        ),
    },
    {
        "name": "아이디얼포맨 퍼펙트 올인원",
        "category": "moisturizer",
        "price_band": "mid",
        "rating": None,
        "is_starter": True,
        "edu_note": (
            "세안 후 1~2펌프를 얼굴 전체에 펴 바르고 두드리면 끝. 토너·로션·에센스를 한 병으로 해결. "
            "잔잔하고 당김이 없으면 적정량. 끈적이면 다음날 양을 줄이세요."
        ),
    },
    {
        "name": "닥터지 그린 마일드 업 선 플러스 SPF50+ PA++++",
        "category": "sunscreen",
        "price_band": "mid",
        "rating": 4.7,
        "is_starter": True,
        "edu_note": (
            "매일 바르는 베이스. 아침 세안→스킨/올인원→이 제품 순. "
            "양은 검지 한 마디(약 500원 동전 크기)를 이마·양볼·코·턱 5점에 찍고 안쪽→바깥쪽으로 펴 발라야 "
            "표기된 SPF 차단력이 나와요(적게 바르면 효과 절반 이하). 약산성·저자극이라 면도 직후도 따갑지 않고 "
            "백탁도 거의 없음. 2~3시간 뒤 덧바름은 선스틱으로."
        ),
    },
    {
        # sunstick: folded into `sunscreen` as a non-starter (base+reapply combo, see header).
        "name": "OBge 포어제로 오일 컨트롤 선스틱 SPF50+ PA++++",
        "category": "sunscreen",
        "price_band": "mid",
        "rating": 4.7,
        "is_starter": False,
        "edu_note": (
            "선스틱은 선크림 대체가 아니라 위에 덧바르는 용도. 아침엔 선크림(닥터지 등)을 제대로 바르고, "
            "외출 직전·2~3시간 후 이마·코·광대·턱에 슥슥 굴려 올리세요. 5초면 끝, 오일컷이라 정오 번들거림도 잡아줘요."
        ),
    },
]


# --- upsert helpers (idempotent) -----------------------------------------


def _upsert_sector(s: Session, data: dict) -> Sector:
    obj = s.scalar(select(Sector).where(Sector.code == data["code"]))
    if obj is None:
        obj = Sector(**data)
        s.add(obj)
    else:
        obj.display_name = data["display_name"]
    return obj


def _upsert_axis(s: Session, data: dict, sector_id: str) -> Axis:
    obj = s.scalar(select(Axis).where(Axis.code == data["code"]))
    if obj is None:
        obj = Axis(sector_id=sector_id, **data)
        s.add(obj)
    else:
        obj.display_name = data["display_name"]
        obj.is_validated = data["is_validated"]
        obj.score_weight = data["score_weight"]
        obj.sector_id = sector_id
    return obj


def _upsert_guide(s: Session, data: dict, axis_id: str) -> Guide:
    obj = s.scalar(select(Guide).where(Guide.code == data["code"]))
    if obj is None:
        obj = Guide(axis_id=axis_id, code=data["code"], title=data["title"])
        s.add(obj)
        s.flush()  # need obj.id for steps
    else:
        obj.title = data["title"]
        obj.axis_id = axis_id

    existing = {st.step_no: st for st in obj.steps}
    for i, (title, body) in enumerate(data["steps"], start=1):
        if i in existing:
            existing[i].title = title
            existing[i].body = body
        else:
            s.add(GuideStep(guide_id=obj.id, step_no=i, title=title, body=body))
    return obj


def _upsert_product(s: Session, data: dict) -> Product:
    obj = s.scalar(select(Product).where(Product.name == data["name"]))
    if obj is None:
        obj = Product(**data)
        s.add(obj)
    else:
        for k, v in data.items():
            setattr(obj, k, v)
    return obj


def seed(session: Session | None = None, *, include_products: bool = True) -> dict[str, int]:
    """Load all reference data. Returns counts for reporting. Idempotent.

    include_products=False면 제품 카탈로그(하드코딩 7개)를 건너뛴다 — 프로덕션은 엑셀 로더
    (seed_catalog.load_category_sheets)를 단일 출처로 쓰므로 중복 적재를 피한다. 기본값 True는
    기존 테스트/동작 보존(자체 완결 참조 데이터셋).
    """
    own = session is None
    s = session or SessionLocal()
    try:
        sector_by_code = {d["code"]: _upsert_sector(s, d) for d in SECTORS}
        s.flush()

        face_id = sector_by_code["face"].id
        axis_by_code = {d["code"]: _upsert_axis(s, d, face_id) for d in AXES}
        s.flush()

        for g in GUIDES:
            _upsert_guide(s, g, axis_by_code[g["axis_code"]].id)

        if include_products:
            for p in PRODUCTS:
                _upsert_product(s, p)

        s.commit()
        return {
            "sectors": len(SECTORS),
            "axes": len(AXES),
            "guides": len(GUIDES),
            "products": len(PRODUCTS) if include_products else 0,
        }
    finally:
        if own:
            s.close()


if __name__ == "__main__":
    counts = seed()
    print("seeded:", counts)
