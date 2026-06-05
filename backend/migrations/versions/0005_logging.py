"""logging - analytics events + quests.guide_viewed_at (STAGE 2 step 9, PRD section 10/11)

Adds the analytics_events table (retention/fun/edu logging) and one column on quests:
guide_viewed_at, the first-view timestamp used by gate 4 ("guide-viewed users vs not").

A5 / constraint #9: analytics_events has NO image column, NO observation-text column, NO
raw-IP column, and NO score column. `meta` is a tiny JSON for safe flags only (booleans /
small ints / enums). Only opaque ids, enums, booleans, timestamps land here. #6: every row
references only the acting user_id; no column points at another user.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0005_logging
Revises: 0004_share_cards
Create Date: 2026-05-31
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0005_logging"
down_revision: Union[str, None] = "0004_share_cards"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "analytics_events",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("event_type", sa.String(length=32), nullable=False),
        sa.Column("scan_id", sa.String(length=32), nullable=True),
        sa.Column("quest_id", sa.String(length=32), nullable=True),
        sa.Column("axis", sa.String(length=32), nullable=True),
        sa.Column("meta", sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_analytics_events_user_id"), "analytics_events", ["user_id"]
    )

    # gate 4: first-view timestamp ("guide-viewed users vs not"). Nullable; stamped once.
    op.add_column(
        "quests",
        sa.Column("guide_viewed_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("quests", "guide_viewed_at")
    op.drop_index(op.f("ix_analytics_events_user_id"), table_name="analytics_events")
    op.drop_table("analytics_events")
