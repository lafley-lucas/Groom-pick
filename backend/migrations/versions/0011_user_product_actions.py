"""user_product_actions - purchase->revisit pickup loop (groom-pick handoff v2.1 section 2.3)

Adds the user_product_actions table: an append-only event log for the purchase->pickup
loop (link_clicked -> purchase_confirmed -> delivery_confirmed, or skipped). products has
no per-user state slot, so this is a separate table.

Idempotency: UNIQUE(user_id, product_id, action) so the same action is never double-logged.
scan_id is nullable (a pre-selfie purchase has no scan) and SET NULL on scan delete so the
action survives. A5/#9: no image, no score, no free text - only closed-set strings + ids.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0011_user_product_actions
Revises: 0010_product_catalog_fields
Create Date: 2026-06-06
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0011_user_product_actions"
down_revision: Union[str, None] = "0010_product_catalog_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_product_actions",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("product_id", sa.String(length=32), nullable=False),
        sa.Column("scan_id", sa.String(length=32), nullable=True),
        sa.Column("action", sa.String(length=24), nullable=False),
        sa.Column("axis", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["scan_id"], ["scans.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "product_id", "action", name="uq_upa_user_product_action"
        ),
    )
    op.create_index(
        "ix_user_product_actions_user_id", "user_product_actions", ["user_id"]
    )
    op.create_index(
        "ix_user_product_actions_product_id", "user_product_actions", ["product_id"]
    )
    op.create_index(
        "ix_user_product_actions_scan_id", "user_product_actions", ["scan_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_user_product_actions_scan_id", table_name="user_product_actions")
    op.drop_index("ix_user_product_actions_product_id", table_name="user_product_actions")
    op.drop_index("ix_user_product_actions_user_id", table_name="user_product_actions")
    op.drop_table("user_product_actions")
