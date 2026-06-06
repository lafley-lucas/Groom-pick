"""users.auth_user_id - Kakao login account link (Phase 2, Supabase Auth)

Adds users.auth_user_id (nullable, indexed): the Supabase Auth user id stamped on a
device's User row when the user logs in with Kakao, so anonymous progress/XP becomes
attributable to the account (no data loss on login). Anonymous users stay null.

A5/#9: no image, no score, no PII - only an opaque Supabase user id. Nullable + additive.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0012_user_auth_user_id
Revises: 0011_user_product_actions
Create Date: 2026-06-07
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0012_user_auth_user_id"
down_revision: Union[str, None] = "0011_user_product_actions"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("auth_user_id", sa.String(length=64), nullable=True))
    op.create_index("ix_users_auth_user_id", "users", ["auth_user_id"])


def downgrade() -> None:
    op.drop_index("ix_users_auth_user_id", table_name="users")
    op.drop_column("users", "auth_user_id")
