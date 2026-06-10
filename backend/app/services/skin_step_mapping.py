"""SKIN_STEP_MAPPING — 피부 종합점수 + 트러블 자가보고 → 루틴 매핑 (핸드오프 v2.1 §5.1).

╔══════════════════════════════════════════════════════════════════════════╗
║  바꾸지 말 것 (호출부 main.py + 프론트가 의존하는 계약):                    ║
║    - 함수 시그니처:  map_skin_steps(skin_score, trouble_level,              ║
║                                     owned_categories=None) -> SkinPlan      ║
║    - 반환 타입:      SkinPlan / SkinStep (필드명·의미)                      ║
║    - SKIN_CATEGORIES 순서/값, TROUBLE_LEVELS 값                            ║
╚══════════════════════════════════════════════════════════════════════════╝

v2.1 핵심: 트러블 정도는 엔진 obs 해석이 아니라 **유저 자가보고 `trouble_level`**로만 분기한다.
진단이 아니라 본인 선택이므로 절대 제약 #8(진단 금지)을 우회한다. (`skin_obs`는 로직에 쓰지 않고
결과화면 표시용으로만 payload에 실린다 — 호출부 §5.2 참고. lighting 유효성은 decide_branch가
이미 S-LowConf로 처리하므로 매핑 입력에서 제외.)

루틴 순서(클렌징→토너→보습→선크림→스팟): 아침/저녁 칩(time_of_day)으로 시점 구분.
  - trouble_level == 'none'   → spot_bha 단계 skip(목록에서 제외).
  - trouble_level == 'mild'   → spot_bha = 'recommend' (저농도 BHA만).
  - trouble_level == 'severe' → spot_bha = 'medical' (제품 대신 피부과 안내, #8 '진단 아님').
  - owned_categories 에 든 단계는 추천 대신 state='owned'(보유중). 단 spot 'medical'은 안전상 유지.
  - product_*_id 는 카탈로그 투입(Phase 4) 후 채워진다. None으로 둔다(프론트가 '준비중' 처리).
  - band 는 2밴드 한국어 라벨: '관리 필요' | '관리 됨' (핸드오프 §7).
"""

from __future__ import annotations

from dataclasses import dataclass, field

# 단일 목록 순서(아침/저녁 칩으로 시점 구분). 클렌징→토너→보습→선크림(아침)→스팟(저녁).
SKIN_CATEGORIES: tuple[str, ...] = (
    "cleansing",  # 클렌징
    "toner",      # 토너 (신규)
    "moisture",   # 보습
    "suncream",   # 선크림 (아침)
    "spot_bha",   # 스팟(BHA) — 저녁, trouble_level로 skip/recommend/medical
)

# 단계별 시간대(아침/저녁 칩). both=아침·저녁, am=아침만, pm=저녁만.
SKIN_STEP_TIME: dict[str, str] = {
    "cleansing": "both",
    "toner": "both",
    "moisture": "both",
    "suncream": "am",
    "spot_bha": "pm",
}
TIME_OF_DAY: tuple[str, ...] = ("both", "am", "pm")

# SkinStep.state 허용값 (프론트 렌더 분기, 핸드오프 §5.3).
SKIN_STATES: tuple[str, ...] = ("recommend", "owned", "medical")

# 트러블 자가보고 값 (§5.5). 진단 아님 — 유저 본인 선택.
TROUBLE_LEVELS: tuple[str, ...] = ("none", "mild", "severe")

# SkinPlan.band 허용값 (2밴드, 핸드오프 §7).
SKIN_BANDS: tuple[str, ...] = ("관리 필요", "관리 됨")


@dataclass
class SkinStep:
    category: str                       # SKIN_CATEGORIES 중 하나
    order: int                          # 1..N (표시 순서; skip 시 순차 재번호)
    state: str                          # 'recommend' | 'owned' | 'medical'
    time_of_day: str = "both"           # 'both' | 'am' | 'pm' (아침/저녁 칩)
    product_primary_id: str | None = None   # T1 (recommend일 때; 카탈로그 Phase 4)
    product_alt_id: str | None = None        # T2
    rest_ids: list[str] = field(default_factory=list)  # T3 (더보기)


@dataclass
class SkinPlan:
    band: str                           # '관리 필요' | '관리 됨'
    steps: list[SkinStep]               # 단계들 (none이면 spot 제외 4단계, 그 외 5단계)
    medical_routing: bool = False       # True면 spot 단계가 의료 라우팅 (= trouble_level=='severe')


def map_skin_steps(
    skin_score: int,
    trouble_level: str,
    owned_categories: list[str] | None = None,
) -> SkinPlan:
    """피부 점수(밴드) + 트러블 자가보고(스팟 게이팅) + 보유 단계 → 루틴 계획.

    순서 고정(SKIN_CATEGORIES): 클렌징·토너·보습(아침·저녁) / 선크림(아침) / 스팟(저녁).
    스팟은 trouble_level로: none=단계 제외, mild=recommend, severe=medical(#8 진단 아님).
    """
    owned = set(owned_categories or [])
    level = trouble_level if trouble_level in TROUBLE_LEVELS else "none"
    band = "관리 됨" if skin_score >= 70 else "관리 필요"

    built: list[tuple[str, str]] = []  # (category, state) — 고정 순서
    for cat in SKIN_CATEGORIES:
        if cat == "spot_bha":
            if level == "none":
                continue  # 트러블 없음 → 스팟 단계 제외
            if level == "severe":
                state = "medical"  # 안전 게이트: 제품 대신 피부과
            else:  # mild
                state = "owned" if cat in owned else "recommend"
        else:
            state = "owned" if cat in owned else "recommend"
        built.append((cat, state))

    steps = [
        SkinStep(category=cat, order=i, state=state, time_of_day=SKIN_STEP_TIME[cat])
        for i, (cat, state) in enumerate(built, start=1)
    ]
    return SkinPlan(band=band, steps=steps, medical_routing=(level == "severe"))
