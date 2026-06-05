"""scan trouble_self_report - skin trouble self-report (groom-pick handoff v2.1 section 5.5)

Adds scans.trouble_self_report (nullable: none|mild|severe). It comes from the scan
REQUEST (a user self-report, NOT the engine) and drives map_skin_steps' spot_bha branch
(none=skip, mild=recommend, severe=medical). Persisted for observability + to avoid
re-asking on a return visit. It is NEVER sent to the vision engine.

A5/#9: no image, no score, no PII - just a small closed-set string. Nullable + additive.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0009_scan_trouble_self_report
Revises: 0008_skin_routine_owned
Create Date: 2026-06-06
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0009_scan_trouble_self_report"
down_revision: Union[str, None] = "0008_skin_routine_owned"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "scans",
        sa.Column("trouble_self_report", sa.String(length=16), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("scans", "trouble_self_report")
