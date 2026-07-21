"""UserProductAction (핸드오프 v2.1 §2.3) — 구매확인→재방문 픽업 루프의 이벤트 로그.

`products`엔 유저별 상태를 담을 자리가 없으므로 분리한다. append-only 이벤트(엄격한 FSM
아님): link_clicked → purchase_confirmed → delivery_confirmed, 또는 조용히 skipped.

멱등(§2.3): UNIQUE(user_id, product_id, action) — 같은 액션을 두 번 적재하지 않는다(재탭/더블클릭
안전). 푸시 알림은 6/9 범위에서 빼고(웹푸시 iOS 제약·알림톡 비용), 재방문 시 홈 상단 픽업 카드로
같은 리텐션 효과를 낸다.

A5/#9: 이미지·점수·자유 텍스트는 여기에 없다 — 닫힌 집합 문자열(action/axis)과 불투명 id만.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.catalog import Product

# 닫힌 집합(앱 코드에서 검증; DB enum 대신 portable string). 그 외 값은 400.
PRODUCT_ACTIONS = (
    "link_clicked",  # 결과/인테이크에서 '구매하러 가기' 클릭 (셀피 전 구매도 회수)
    "purchase_confirmed",  # 재방문 픽업 카드에서 "응, 주문했어"
    "delivery_confirmed",  # 재방문 픽업 카드에서 "응, 왔어" -> 해당 축 퀘스트 진입
    "skipped",  # 응답 없이 이탈(조용히, 비난 톤 0 / #4)
)
# 재방문 픽업 카드 분기용(눈썹=배송 즉시 1회성, 피부=길게). 그 외 값은 400.
ACTION_AXES = ("eyebrow", "skin")
# 클릭 귀속 가능한 설문 instrument 닫힌 집합(CP-8). 그 외 값은 조용히 null(400 아님 —
# 귀속 메타일 뿐 액션 자체는 유효).
SURVEY_INSTRUMENTS = (
    "baumann_male_12", "baumann_male_64", "baumann_male_64_v2", "quick_male_12_v2",
)


class UserProductAction(PkMixin, TimestampMixin, Base):
    __tablename__ = "user_product_actions"
    __table_args__ = (
        # 멱등(§2.3): 같은 (유저, 제품, 액션) 중복 적재 방지.
        UniqueConstraint("user_id", "product_id", "action", name="uq_upa_user_product_action"),
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    product_id: Mapped[str] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # 어느 스캔 추천에서 나왔나(귀속). 셀피 전 구매면 null. 스캔 삭제 시에도 액션은 남김(SET NULL).
    scan_id: Mapped[str | None] = mapped_column(
        ForeignKey("scans.id", ondelete="SET NULL"), nullable=True, index=True
    )
    action: Mapped[str] = mapped_column(String(24), nullable=False)
    axis: Mapped[str] = mapped_column(String(16), nullable=False)
    # 어느 설문(instrument) 결과 화면에서 나온 클릭인가(12 vs 64 전환 분리 측정, CP-8).
    # 닫힌 집합(핸들러 검증) 밖이면 null. 사진 스캔 유래면 null + scan_id 사용.
    instrument_id: Mapped[str | None] = mapped_column(String(32), nullable=True)

    product: Mapped["Product"] = relationship()
