"""user skin type self report - skin type survey (handoff copy_skintype PART B)

Adds users.skin_type_self_report (dry|oily|combination|normal) and
users.sensitive_flag (none|mild|strong): the DETERMINISTIC verdict of the 3-question
self survey (B3). NULL = not taken yet. Closed sets live in services/skin_type.py and
the endpoint validates option codes, so no free text can land here.

Not a diagnosis (#8): the user answered observable facts; we computed the leaning.
B1: the dry-vs-oily axis is engine-unsupported, so this survey value always wins and
feeds the B5 texture weighting of product ranking (sort weight only, zero new SKUs).
A5/#9: no image, no score, no PII - two short enum strings.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

NOTE on the chain: main's head is 0012. Migration 0013_product_image_url lives on the
UNMERGED branch feat/product-image-url-backend, so this revision must NOT point at it
(the suite's upgrade-head round-trip would fail on main). When that branch merges, the
history will have two heads (0013 and 0014, both off 0012) - resolve with
`alembic merge heads` before the next `upgrade`, which applies whichever the DB lacks.

Revision ID: 0014_user_skin_type
Revises: 0012_user_auth_user_id
Create Date: 2026-06-13
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0014_user_skin_type"
down_revision: Union[str, None] = "0012_user_auth_user_id"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("skin_type_self_report", sa.String(length=16), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("sensitive_flag", sa.String(length=8), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "sensitive_flag")
    op.drop_column("users", "skin_type_self_report")
