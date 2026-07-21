"""v2 source tracking - 리커트 전환 핸드오프 §6/§B-4(CP-8)

Adds:
  * users.baumann_source (String(16), nullable) — baumann_type이 어느 instrument에서
    왔는지(quick_v2 | precision_v2 | ...). null = v2 이전 저장분(v1 유래로 간주).
  * user_product_actions.instrument_id (String(32), nullable) — 설문 결과 화면발 클릭의
    12 vs 64 전환 분리 측정. 사진 스캔 유래 클릭은 기존 scan_id를 계속 쓴다.

Both nullable + no backfill → 기존 행 무영향, 다운타임 0. 배포 순서: 이 마이그레이션을
prod에 먼저 적용한 뒤 백엔드 코드를 배포한다(코드가 새 컬럼에 쓰기 때문).

Revision ID: 0017_v2_source_tracking
Revises: 0016_product_slot_catalog
Create Date: 2026-07-22
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0017_v2_source_tracking"
down_revision: Union[str, None] = "0016_product_slot_catalog"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("baumann_source", sa.String(length=16), nullable=True))
    op.add_column(
        "user_product_actions",
        sa.Column("instrument_id", sa.String(length=32), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("user_product_actions", "instrument_id")
    op.drop_column("users", "baumann_source")
