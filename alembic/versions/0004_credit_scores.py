"""Add credit_score_entries table for per-user credit score history tracking.

Revision ID: 0004_credit_scores
Revises: 0003_user_notepads
Create Date: 2026-11-26
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0004_credit_scores"
down_revision = "0003_user_notepads"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the credit_score_entries table with tenant-scoped date index."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "credit_score_entries" not in existing_tables:
        op.create_table(
            "credit_score_entries",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column(
                "user_id",
                sa.String(length=36),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
                index=True,
            ),
            sa.Column("recorded_date", sa.Date(), nullable=False),
            sa.Column("score", sa.Integer(), nullable=False),
            sa.Column("bureau", sa.String(length=32), nullable=False, server_default="equifax"),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        )
        op.create_index(
            "ix_credit_scores_user_date",
            "credit_score_entries",
            ["user_id", "recorded_date"],
        )


def downgrade() -> None:
    """Drop the credit_score_entries table."""
    op.drop_index("ix_credit_scores_user_date", table_name="credit_score_entries")
    op.drop_table("credit_score_entries")
