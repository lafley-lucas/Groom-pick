"""axis notify - locked-axis demand signal (STAGE 2 F4.4)

Adds the axis_notify_requests table: one row per (device_id, axis) when a user taps a
LockedAxisCard ("출시되면 알림 받기") for a not-yet-validated axis (shave/sideburn). The COUNT
is the real-demand signal for whether the locked axis is worth building (F4 risk table).

A5 / constraint #9: NO image column, NO observation-text column, NO raw-IP column, NO score
column. Only the anonymous device_id, an axis enum, and a created_at timestamp. The unique
(device_id, axis) constraint makes a repeat tap idempotent so demand can't be inflated.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0006_axis_notify
Revises: 0005_logging
Create Date: 2026-06-01
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0006_axis_notify"
down_revision: Union[str, None] = "0005_logging"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "axis_notify_requests",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("device_id", sa.String(length=64), nullable=False),
        sa.Column("axis", sa.String(length=32), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("device_id", "axis", name="uq_axis_notify_device_axis"),
    )
    op.create_index(
        op.f("ix_axis_notify_requests_device_id"),
        "axis_notify_requests",
        ["device_id"],
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_axis_notify_requests_device_id"),
        table_name="axis_notify_requests",
    )
    op.drop_table("axis_notify_requests")
