"""User + Intake (§8).

User identity is an anonymous device/session id (no auth, no age gate in v0 — see
project decision #2). `device_id` is a *separate* indexed identifier, NOT the PK, so a
real account can be linked later without rewriting foreign keys. `age` exists as a
nullable, currently-unused slot only (no age logic is built on it).

Progress fields (level / total_xp / total_score / streak_days) are the C3 state that
the ProgressService mutates inside a single transaction with optimistic locking; the
`version_id` column powers that lock (SQLAlchemy version_id_col).

XP/level are ACTION progress (fast, user-controlled); total_score mirrors the slow,
honest engine score. They are deliberately separate (PRD §6 game architecture).
"""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models._mixins import PkMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.progress import RoutineCheckin
    from app.models.quest import Quest
    from app.models.rewards import AwardedReward, CollectionCard
    from app.models.scan import Scan
    from app.models.share import ShareCard

# Stored as plain strings (portable) + validated in app code rather than DB enum types.
ENTRY_MODES = ("unsure", "browse")  # §9.3 S-Mode
ENTRY_PATHS = ("selfie", "intake")  # v0.4 §9-A two paths converging
# 축-먼저 퍼널의 입구 선택 (핸드오프 §3): 방법만 / 제품만 / 바로 셀피. 모두 결국 셀피로 funnel.
ENTRY_CHOICES = ("method", "products", "selfie")


class User(PkMixin, TimestampMixin, Base):
    __tablename__ = "users"

    # Anonymous session/device identity. Unique + indexed; PK stays opaque so future
    # account-linking just attaches another identity to this same row.
    device_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)

    # Phase 2 카카오 로그인(Supabase Auth): 로그인 시 이 기기 유저에 Supabase user id를 도장찍어
    # 익명 진행/XP를 계정에 귀속(데이터 유실 방지). 비로그인은 null. 같은 계정이 다른 기기로
    # 로그인하는 병합(merge)은 후속 — 지금은 '연결 기록'만(nullable, indexed).
    auth_user_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)

    entry_mode: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    entry_path: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)

    # Unused nullable slot (decision #2: NO age logic / no age verification in v0).
    age: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # Phase 3 루틴 머지(핸드오프 §5.4): 유저가 '이미 쓰는' 피부 단계(SKIN_CATEGORIES 부분집합).
    # 해당 단계는 추천 대신 '보유중'으로 표시. SQLAlchemy JSON → SQLite=TEXT, Postgres=JSONB.
    # 빈 리스트(기본)면 전 단계 정상 추천(부담 0).
    skin_routine_owned: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)

    # 피부타입 자가 설문(핸드오프 copy_skintype PART B, B3 데이터 필드). 진단 아님(#8) —
    # 관찰 가능한 답 3개에서 결정론 판정한 값. null = 설문 전. 닫힌 집합은 services/skin_type.py
    # (SKIN_TYPES / SENSITIVE_FLAGS)가 권위이고 엔드포인트가 검증한다(자유 텍스트 저장 금지).
    # B1: 건성↔지성 축은 엔진 미지원 → 항상 이 설문 값이 우선(추천 제형 가중치 B5의 입력).
    skin_type_self_report: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    sensitive_flag: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)

    # 바우만 빠른 진단(2026-06-16 spec). 4글자 코드(예 "OSPW"). null = 설문 전. 채점 권위는
    # services/baumann.py. 이 컬럼은 'MBTI 모먼트' 재조회용 — 제품 정렬엔 위의 파생 2값을 쓴다.
    baumann_type: Mapped[Optional[str]] = mapped_column(String(4), nullable=True)
    # 어느 instrument로 얻은 타입인가(리커트 전환 핸드오프 §6 source). 닫힌 집합:
    # quick_v1|precision_v1|quick_v2|precision_v2. null = v2 이전 저장분(v1 유래로 간주).
    baumann_source: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)

    # --- C3 progress state (mutated only via ProgressService, single txn) ---
    level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    total_xp: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    streak_days: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_scan_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Most recent check-in date (used to compute streak continuity, C3).
    last_checkin_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    # Optimistic-lock token. Bumped automatically on every flush by SQLAlchemy.
    version_id: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    __mapper_args__ = {"version_id_col": version_id}

    intakes: Mapped[list["Intake"]] = relationship(back_populates="user")
    scans: Mapped[list["Scan"]] = relationship(back_populates="user")
    quests: Mapped[list["Quest"]] = relationship(back_populates="user")
    checkins: Mapped[list["RoutineCheckin"]] = relationship(back_populates="user")
    collection_cards: Mapped[list["CollectionCard"]] = relationship(back_populates="user")
    awarded_rewards: Mapped[list["AwardedReward"]] = relationship(back_populates="user")
    share_cards: Mapped[list["ShareCard"]] = relationship(back_populates="user")


class Intake(PkMixin, TimestampMixin, Base):
    """3-question questionnaire path (v0.4 §9-A). The 'bridge to the selfie', not a
    destination: `converted_to_selfie` records whether the user joined the engine loop.
    Has NO score (intake only infers a starting axis).
    """

    __tablename__ = "intakes"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # 3 questions max (PRD: more than 3 is itself decision burden). Legacy q-path only;
    # the axis-first funnel (핸드오프 §3) leaves these NULL and uses entry_choice + a
    # user-picked axis instead.
    q1_concern: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    q2_routine: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    q3_time: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)

    # 축-먼저 퍼널의 입구 선택 (method|products|selfie). 레거시 q-경로에선 None.
    entry_choice: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    # Safety net: "don't know" routes to eyebrow (fastest instant win). In the axis-first
    # funnel this is simply the axis the user explicitly picked (eyebrow|skin).
    inferred_axis: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    # Did the questionnaire user cross the bridge into the selfie loop? (gate ②)
    converted_to_selfie: Mapped[bool] = mapped_column(default=False, nullable=False)

    user: Mapped["User"] = relationship(back_populates="intakes")
