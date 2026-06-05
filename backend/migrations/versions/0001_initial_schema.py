"""initial schema — STAGE 2 step ① full data model (§8)

Creates: sectors, axes, users, scans, guides, guide_steps, products, quests,
recommendations, routine_checkins.

Constraint reminders baked into the schema:
  * scans has NO image-bytes column (#9/A5); image_ref is a nullable reference slot.
  * products/recommendations have NO ad/sponsorship/paid-rank column (#5).
  * products store price_band only, never an exact price (§7.3).
  * guides/guide_steps store first-party text only, no external embed url (#7).

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-05-30
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "sectors",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("display_name", sa.String(length=64), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code"),
    )

    op.create_table(
        "axes",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("display_name", sa.String(length=64), nullable=False),
        sa.Column("sector_id", sa.String(length=32), nullable=False),
        sa.Column("is_validated", sa.Boolean(), nullable=False),
        sa.Column("score_weight", sa.Float(), nullable=False),
        sa.ForeignKeyConstraint(["sector_id"], ["sectors.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code", name="uq_axes_code"),
    )
    op.create_index("ix_axes_sector_id", "axes", ["sector_id"])

    op.create_table(
        "users",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("device_id", sa.String(length=64), nullable=False),
        sa.Column("entry_mode", sa.String(length=16), nullable=True),
        sa.Column("entry_path", sa.String(length=16), nullable=True),
        sa.Column("age", sa.Integer(), nullable=True),
        sa.Column("level", sa.Integer(), nullable=False),
        sa.Column("total_xp", sa.Integer(), nullable=False),
        sa.Column("total_score", sa.Integer(), nullable=False),
        sa.Column("streak_days", sa.Integer(), nullable=False),
        sa.Column("last_scan_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_checkin_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("version_id", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("device_id"),
    )
    op.create_index("ix_users_device_id", "users", ["device_id"], unique=True)

    op.create_table(
        "intakes",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("q1_concern", sa.String(length=64), nullable=True),
        sa.Column("q2_routine", sa.String(length=64), nullable=True),
        sa.Column("q3_time", sa.String(length=64), nullable=True),
        sa.Column("inferred_axis", sa.String(length=32), nullable=True),
        sa.Column("converted_to_selfie", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_intakes_user_id", "intakes", ["user_id"])

    op.create_table(
        "scans",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        # image_ref: NON-PERSISTENT reference slot only. NEVER image bytes/base64 (#9/A5).
        sa.Column("image_ref", sa.String(length=128), nullable=True),
        sa.Column("is_face_visible", sa.Boolean(), nullable=False),
        sa.Column("lighting_note", sa.Text(), nullable=False),
        sa.Column("partial_occlusion", sa.Text(), nullable=False),
        sa.Column("prompt_version", sa.String(length=32), nullable=False),
        sa.Column("eyebrow_score", sa.Integer(), nullable=True),
        sa.Column("eyebrow_confidence", sa.Float(), nullable=True),
        sa.Column("eyebrow_signals", sa.JSON(), nullable=True),
        sa.Column("eyebrow_obs", sa.Text(), nullable=True),
        sa.Column("eyebrow_quest", sa.Text(), nullable=True),
        sa.Column("skin_score", sa.Integer(), nullable=True),
        sa.Column("skin_confidence", sa.Float(), nullable=True),
        sa.Column("skin_signals", sa.JSON(), nullable=True),
        sa.Column("skin_obs", sa.Text(), nullable=True),
        sa.Column("skin_quest", sa.Text(), nullable=True),
        sa.Column("overall_note", sa.Text(), nullable=False),
        sa.Column("felt_score_ok", sa.Boolean(), nullable=True),
        sa.Column("felt_obs_ok", sa.Boolean(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_scans_user_id", "scans", ["user_id"])

    op.create_table(
        "guides",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("axis_id", sa.String(length=32), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.ForeignKeyConstraint(["axis_id"], ["axes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code", name="uq_guides_code"),
    )
    op.create_index("ix_guides_axis_id", "guides", ["axis_id"])

    op.create_table(
        "guide_steps",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("guide_id", sa.String(length=32), nullable=False),
        sa.Column("step_no", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("illust_ref", sa.String(length=128), nullable=True),
        sa.ForeignKeyConstraint(["guide_id"], ["guides.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("guide_id", "step_no", name="uq_guide_steps_guide_step"),
    )
    op.create_index("ix_guide_steps_guide_id", "guide_steps", ["guide_id"])

    op.create_table(
        "products",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("category", sa.String(length=64), nullable=False),
        # price_band ONLY — never an exact price (§7.3).
        sa.Column("price_band", sa.String(length=16), nullable=False),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column("rating", sa.Float(), nullable=True),
        sa.Column("is_starter", sa.Boolean(), nullable=False),
        sa.Column("edu_note", sa.Text(), nullable=True),
        # NOTE: deliberately NO ad/sponsorship/paid-rank column (#5).
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_products_category", "products", ["category"])

    op.create_table(
        "quests",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("scan_id", sa.String(length=32), nullable=True),
        sa.Column("axis_id", sa.String(length=32), nullable=False),
        sa.Column("product_id", sa.String(length=32), nullable=True),
        sa.Column("how_to_guide_id", sa.String(length=32), nullable=True),
        sa.Column("type", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["scan_id"], ["scans.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["axis_id"], ["axes.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["how_to_guide_id"], ["guides.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_quests_user_id", "quests", ["user_id"])
    op.create_index("ix_quests_scan_id", "quests", ["scan_id"])
    op.create_index("ix_quests_axis_id", "quests", ["axis_id"])

    op.create_table(
        "recommendations",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("scan_id", sa.String(length=32), nullable=False),
        sa.Column("axis_id", sa.String(length=32), nullable=False),
        sa.Column("product_id", sa.String(length=32), nullable=False),
        sa.Column("rank", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["scan_id"], ["scans.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["axis_id"], ["axes.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "scan_id", "axis_id", "product_id", name="uq_reco_scan_axis_product"
        ),
    )
    op.create_index("ix_recommendations_scan_id", "recommendations", ["scan_id"])
    op.create_index("ix_recommendations_axis_id", "recommendations", ["axis_id"])
    op.create_index("ix_recommendations_product_id", "recommendations", ["product_id"])

    op.create_table(
        "routine_checkins",
        sa.Column("id", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.String(length=32), nullable=False),
        sa.Column("type", sa.String(length=32), nullable=False),
        sa.Column("xp_awarded", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_routine_checkins_user_id", "routine_checkins", ["user_id"])


def downgrade() -> None:
    op.drop_table("routine_checkins")
    op.drop_table("recommendations")
    op.drop_table("quests")
    op.drop_table("products")
    op.drop_table("guide_steps")
    op.drop_table("guides")
    op.drop_table("scans")
    op.drop_table("intakes")
    op.drop_table("users")
    op.drop_table("axes")
    op.drop_table("sectors")
