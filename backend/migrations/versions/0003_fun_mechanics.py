"""fun mechanics - collection cards + awarded rewards (STAGE 2 steps 6-7, M3)

Adds the two tiny fun-loop tables. Both are append-only ledgers with NO image, NO
observation text, NO PII (only opaque codes + timestamps), and NO column referencing
another user (constraint #6: comparison is only with your own past).

  * collection_cards: unique(user_id, code) makes "first engagement only" structural.
  * awarded_rewards : unique(user_id, kind, period_key) makes every grant idempotent so a
    deterministic schedule (weekly period / streak anniversary) is paid exactly once (D4,
    no RNG).

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0003_fun_mechanics
Revises: 0002_infra_guards
Create Date: 2026-05-31
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003_fun_mechanics"
down_revision: Union[str, None] = "0002_infra_guards"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "collection_cards",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("code", sa.String(length=48), nullable=False),
        sa.Column("earned_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "code", name="uq_collection_user_code"),
    )
    op.create_index(
        op.f("ix_collection_cards_user_id"), "collection_cards", ["user_id"]
    )

    op.create_table(
        "awarded_rewards",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("period_key", sa.String(length=48), nullable=False),
        sa.Column("awarded_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "kind", "period_key", name="uq_awarded_user_kind_period"
        ),
    )
    op.create_index(
        op.f("ix_awarded_rewards_user_id"), "awarded_rewards", ["user_id"]
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_awarded_rewards_user_id"), table_name="awarded_rewards")
    op.drop_table("awarded_rewards")
    op.drop_index(op.f("ix_collection_cards_user_id"), table_name="collection_cards")
    op.drop_table("collection_cards")
