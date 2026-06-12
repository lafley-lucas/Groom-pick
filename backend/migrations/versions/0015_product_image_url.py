"""product image_url - product preview thumbnail (task 5)

Adds a nullable `image_url` to products: a preview thumbnail for the recommendation cards
(self-hosted /products/*.jpg or an external URL). Additive + nullable, so existing rows are
unaffected and the column defaults to NULL until images are populated.

Chained AFTER 0014_user_skin_type (the skin-type survey migration that already landed on main)
to keep a single linear head — avoids the 0013/0014 two-head split that an independent 0013
(down=0012) would have created.

Cross-dialect via batch_alter_table (test_migration runs the chain on SQLite; runtime is
Supabase Postgres). ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0015_product_image_url
Revises: 0014_user_skin_type
Create Date: 2026-06-13
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0015_product_image_url"
down_revision: Union[str, None] = "0014_user_skin_type"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("products") as b:
        b.add_column(sa.Column("image_url", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("products") as b:
        b.drop_column("image_url")
