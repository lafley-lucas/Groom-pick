"""skin routine owned - routine merge (groom-pick handoff section 5.4)

Adds users.skin_routine_owned (JSON, default empty list): the skin steps the user
says they ALREADY use. Those steps are shown as 'owned' (not re-recommended). Empty
list (the default) means every step is recommended normally - zero burden.

JSON column = TEXT on SQLite, JSONB on Postgres (SQLAlchemy sa.JSON). Non-null with a
server default of '[]' so existing rows backfill cleanly. A5/#9: no image, no score,
no PII - only a small closed-set list of category codes.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0008_skin_routine_owned
Revises: 0007_intake_entry_choice
Create Date: 2026-06-05
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0008_skin_routine_owned"
down_revision: Union[str, None] = "0007_intake_entry_choice"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "skin_routine_owned",
            sa.JSON(),
            nullable=False,
            server_default="[]",
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "skin_routine_owned")
