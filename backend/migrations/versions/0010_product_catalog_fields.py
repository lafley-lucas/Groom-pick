"""product catalog fields - v2.1 catalog (groom-pick handoff section 2.1)

Extends products for the real catalog load: axis, tier, price_krw, vendor, review_signal,
score100; and widens price_band to a DISPLAY string (e.g. "W900"), nullable. (v2.1 + the
style mockups show prices, superseding the old band-only stance. The load-bearing #5
"no paid-rank / no sponsorship" column stays absent.)

Cross-dialect: uses batch_alter_table so the price_band TYPE change also works on SQLite
(test_migration runs the chain on SQLite; runtime is Supabase Postgres). Additive + nullable.

ASCII-only on purpose (past cp949 / em-dash crash on Windows console).

Revision ID: 0010_product_catalog_fields
Revises: 0009_scan_trouble_self_report
Create Date: 2026-06-06
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0010_product_catalog_fields"
down_revision: Union[str, None] = "0009_scan_trouble_self_report"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("products") as b:
        b.add_column(sa.Column("axis", sa.String(length=16), nullable=True))
        b.add_column(sa.Column("tier", sa.String(length=8), nullable=True))
        b.add_column(sa.Column("price_krw", sa.Integer(), nullable=True))
        b.add_column(sa.Column("vendor", sa.String(length=64), nullable=True))
        b.add_column(sa.Column("review_signal", sa.String(length=64), nullable=True))
        b.add_column(sa.Column("score100", sa.Integer(), nullable=True))
        b.alter_column(
            "price_band",
            existing_type=sa.String(length=16),
            type_=sa.String(length=48),
            existing_nullable=False,
            nullable=True,
        )


def downgrade() -> None:
    with op.batch_alter_table("products") as b:
        b.alter_column(
            "price_band",
            existing_type=sa.String(length=48),
            type_=sa.String(length=16),
            existing_nullable=True,
            nullable=False,
        )
        b.drop_column("score100")
        b.drop_column("review_signal")
        b.drop_column("vendor")
        b.drop_column("price_krw")
        b.drop_column("tier")
        b.drop_column("axis")
