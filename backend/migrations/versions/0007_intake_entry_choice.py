"""intake entry_choice - axis-first funnel entry (groom-pick handoff section 3)

Adds intakes.entry_choice (nullable): which intake entry the user picked in the
axis-first funnel - 'method' (how-to only) | 'products' (catalog only) | 'selfie'
(straight to camera). All three still funnel to the selfie loop; this column just
records which door they came through (gate 2 measurement). Legacy q1/q2/q3 intakes
leave it NULL.

A5 / constraint #9: no image, no observation text, no raw IP, no score. Only a small
closed-set string. Nullable + additive, so existing rows are unaffected.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0007_intake_entry_choice
Revises: 0006_axis_notify
Create Date: 2026-06-05
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0007_intake_entry_choice"
down_revision: Union[str, None] = "0006_axis_notify"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "intakes",
        sa.Column("entry_choice", sa.String(length=16), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("intakes", "entry_choice")
