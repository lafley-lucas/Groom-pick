"""SKIN_STEP_MAPPING — 피부 종합점수 → 5단계 추천 매핑 (핸드오프 §5.1).

╔══════════════════════════════════════════════════════════════════════════╗
║  ⚠️  map_skin_steps() 의 *본체*는 mj 작업 영역입니다.                       ║
║      아래는 앱이 돌아가게 하는 임시 STUB(결정론적)입니다. mj가 본체를       ║
║      채워 이 STUB를 교체하세요.                                            ║
║                                                                            ║
║  바꾸지 말 것 (호출부 main.py + 프론트가 의존하는 계약):                    ║
║    - 함수 시그니처:  map_skin_steps(skin_score, skin_obs, lighting_ok,      ║
║                                     owned_categories=None) -> SkinPlan      ║
║    - 반환 타입:      SkinPlan / SkinStep (필드명·의미)                      ║
║    - SKIN_CATEGORIES 순서/값                                               ║
║  자유롭게 바꿀 것: 함수 내부 로직(밴드 임계값, 트러블 판정, 제품 선택 등).  ║
╚══════════════════════════════════════════════════════════════════════════╝

규칙 (핸드오프 §5):
  - owned_categories 에 든 단계는 추천 대신 state='owned'(보유중)으로 표시.
  - 심각 트러블 신호가 있으면 spot_bha 단계는 state='medical' → 제품 대신 피부과
    안내(절대 제약 #8, '진단' 아님). 그 외엔 state='recommend'.
  - product_*_id 는 카탈로그 투입(Phase 4) 후 채워진다. STUB은 None으로 둔다
    (프론트는 product가 없으면 '추천 준비중'으로 우아하게 처리).
  - band 는 2밴드 한국어 라벨: '관리 필요' | '관리 됨' (핸드오프 §7).
"""

from __future__ import annotations

from dataclasses import dataclass, field

# 피부 5단계 카테고리 = 루틴 순서 (1→5). 핸드오프 §2.1 / §5.3.
SKIN_CATEGORIES: tuple[str, ...] = (
    "cleansing",  # 1 클렌징
    "soothing",   # 2 진정
    "spot_bha",   # 3 스팟(BHA) — 심하면 의료 라우팅
    "moisture",   # 4 보습
    "suncream",   # 5 선크림
)

# SkinStep.state 허용값 (프론트 렌더 분기, 핸드오프 §5.3).
SKIN_STATES: tuple[str, ...] = ("recommend", "owned", "medical")

# SkinPlan.band 허용값 (2밴드, 핸드오프 §7).
SKIN_BANDS: tuple[str, ...] = ("관리 필요", "관리 됨")


@dataclass
class SkinStep:
    category: str                       # SKIN_CATEGORIES 중 하나
    order: int                          # 1..5 (루틴 순서)
    state: str                          # 'recommend' | 'owned' | 'medical'
    product_primary_id: str | None = None   # T1 (recommend일 때; 카탈로그 Phase 4)
    product_alt_id: str | None = None        # T2
    rest_ids: list[str] = field(default_factory=list)  # T3 (더보기)


@dataclass
class SkinPlan:
    band: str                           # '관리 필요' | '관리 됨'
    steps: list[SkinStep]               # 최대 5단계 (cleansing→suncream)
    medical_routing: bool = False       # True면 spot 단계가 의료 라우팅


def map_skin_steps(
    skin_score: int,
    skin_obs: str,
    lighting_ok: bool,
    owned_categories: list[str] | None = None,
) -> SkinPlan:
    """엔진 피부 점수(+자유서술 관찰 + 조명 유효성 + 보유 단계) → 5단계 계획.

    ⚠️ STUB — mj가 본체를 채워 교체. 현재는 계약을 만족하는 최소 결정론 구현이다.
    """
    owned = set(owned_categories or [])

    # 임시 트러블 프록시(매우 보수적). mj가 엔진 신호 기반으로 정교화할 영역.
    obs = skin_obs or ""
    severe_trouble = any(k in obs for k in ("심한 트러블", "농포", "낭종", "심한 여드름"))

    band = "관리 됨" if skin_score >= 70 else "관리 필요"

    steps: list[SkinStep] = []
    for order, cat in enumerate(SKIN_CATEGORIES, start=1):
        if cat in owned:
            state = "owned"
        elif cat == "spot_bha" and severe_trouble:
            state = "medical"
        else:
            state = "recommend"
        # product_*_id 는 STUB에선 비움(카탈로그 Phase 4 + mj 선택 로직).
        steps.append(SkinStep(category=cat, order=order, state=state))

    return SkinPlan(band=band, steps=steps, medical_routing=severe_trouble)
