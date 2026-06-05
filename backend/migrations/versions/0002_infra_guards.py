"""infra guards — rate-limit + cost counters (STAGE 2 step ②, B3)

Adds operational counter tables for the rate limiter and cost alarm. These hold NO
image, NO observation text, NO plaintext IP (#9 / A5 / PIPA): rate_counters.key is
`session:{device_id}` or `ip:{salted_hash}` only.

Revision ID: 0002_infra_guards
Revises: 0001_initial_schema
Create Date: 2026-05-30
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002_infra_guards"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "rate_counters",
        # session:{device_id} | ip:{salted_hash} — never a plaintext IP.
        sa.Column("key", sa.String(length=96), nullable=False),
        sa.Column("window_date", sa.Date(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("key", "window_date", name="pk_rate_counters"),
    )

    op.create_table(
        "cost_counters",
        sa.Column("window_date", sa.Date(), nullable=False),
        sa.Column("scan_count", sa.Integer(), nullable=False),
        sa.Column("alarm_fired", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("window_date"),
    )


def downgrade() -> None:
    op.drop_table("cost_counters")
    op.drop_table("rate_counters")
