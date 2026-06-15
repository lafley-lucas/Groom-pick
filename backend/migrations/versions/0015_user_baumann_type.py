"""user baumann_type - baumann quick report (2026-06-16 spec)

Adds users.baumann_type (4-letter code e.g. "OSPW"), the deterministic verdict of the
14-question quick report. NULL = not taken. Scoring authority is services/baumann.py;
the endpoint validates option codes so no free text lands here. The legacy
skin_type_self_report / sensitive_flag columns are still derived+written alongside, so
the existing scan ranking and "type confirm" chip keep working unchanged.

NOTE on the chain: main's head is 0014_user_skin_type (0013 lives on the unmerged branch
feat/product-image-url-backend). This revision points at 0014 so the suite's upgrade-head
round-trip passes on main.

Revision ID: 0015_user_baumann_type
Revises: 0014_user_skin_type
Create Date: 2026-06-16
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0015_user_baumann_type"
down_revision: Union[str, None] = "0014_user_skin_type"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("baumann_type", sa.String(length=4), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "baumann_type")
