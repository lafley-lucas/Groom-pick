"""share cards - signed before/after improvement cards (STAGE 2 step 8, B5)

Adds the share_cards table. The row stores ONLY an opaque HMAC-signed token + metadata:
NO image/base64 (#9/A5), NO score column (#1/M5 - the token payload is band labels + level +
date only), and NO column referencing another user (#6 - a card is your own improvement).

`revoked` is a soft kill-switch (a revoked card returns 410 on read). The token is self-
verifying, so the row exists mainly for revocation + auditing; the read endpoint still
re-verifies the HMAC (B5).

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0004_share_cards
Revises: 0003_fun_mechanics
Create Date: 2026-05-31
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004_share_cards"
down_revision: Union[str, None] = "0003_fun_mechanics"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "share_cards",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("scan_id", sa.String(length=32), nullable=False),
        sa.Column("token", sa.Text(), nullable=False),
        sa.Column("revoked", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["scan_id"], ["scans.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_share_cards_user_id"), "share_cards", ["user_id"])


def downgrade() -> None:
    op.drop_index(op.f("ix_share_cards_user_id"), table_name="share_cards")
    op.drop_table("share_cards")
