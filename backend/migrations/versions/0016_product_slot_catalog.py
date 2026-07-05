"""product slot catalog - v3 slot routing fields (catalog v3 sync spec section 2)

Additive + nullable. scan (category-vocab) path untouched. purchase_url reuses the
existing source_url column (no new url column). edu_note is already nullable so the
handoff's DROP NOT NULL is a no-op and is skipped. batch_alter_table keeps SQLite
(test) in sync with Postgres (prod). ASCII-only comments (past cp949 console crash).

Revision ID: 0016_product_slot_catalog
Revises: 0015_user_baumann_type
Create Date: 2026-07-05
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0016_product_slot_catalog"
down_revision: Union[str, None] = "0015_user_baumann_type"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("products") as b:
        b.add_column(sa.Column("slot_id", sa.Text(), nullable=True))
        b.add_column(sa.Column("routing_code", sa.Text(), nullable=True))
        b.add_column(sa.Column("brand", sa.Text(), nullable=True))
        b.add_column(sa.Column("axis_oildry", sa.Text(), nullable=True))
        b.add_column(sa.Column("axis_sens", sa.Text(), nullable=True))
        b.add_column(sa.Column("ingredients", sa.Text(), nullable=True))
    op.create_index("idx_products_slot", "products", ["slot_id"])


def downgrade() -> None:
    op.drop_index("idx_products_slot", table_name="products")
    with op.batch_alter_table("products") as b:
        b.drop_column("ingredients")
        b.drop_column("axis_sens")
        b.drop_column("axis_oildry")
        b.drop_column("brand")
        b.drop_column("routing_code")
        b.drop_column("slot_id")
