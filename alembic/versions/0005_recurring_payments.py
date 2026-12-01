"""Add recurring_payments table for per-user recurring monthly payment calendar.

Revision ID: 0005_recurring_payments
Revises: 0004_credit_scores
Create Date: 2026-11-26
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0005_recurring_payments"
down_revision = "0004_credit_scores"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the recurring_payments table with tenant-scoped due_day index."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "recurring_payments" not in existing_tables:
        op.create_table(
            "recurring_payments",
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
            sa.Column("name", sa.String(length=120), nullable=False),
            sa.Column("amount", sa.Numeric(14, 2), nullable=False),
            sa.Column("due_day", sa.Integer(), nullable=False),
            sa.Column("category_name", sa.String(length=120), nullable=False, server_default=""),
            sa.Column("payment_method", sa.String(length=32), nullable=False, server_default="debit"),
            sa.Column(
                "payment_account_id",
                sa.String(length=36),
                sa.ForeignKey("payment_accounts.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("autopay", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        )
        op.create_index(
            "ix_recurring_payments_user_due",
            "recurring_payments",
            ["user_id", "due_day"],
        )


def downgrade() -> None:
    """Drop the recurring_payments table."""
    op.drop_index("ix_recurring_payments_user_due", table_name="recurring_payments")
    op.drop_table("recurring_payments")
