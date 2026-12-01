"""Add payment_accounts table and transaction payment_method / payment_account_id columns.

Revision ID: 0002_payment_accounts
Revises: 0001_initial_schema
Create Date: 2026-11-24
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0002_payment_accounts"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create payment_accounts and link transactions to payment methods and accounts."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "payment_accounts" not in existing_tables:
        op.create_table(
            "payment_accounts",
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
            sa.Column("account_type", sa.String(length=32), nullable=False, server_default="checking"),
            sa.Column("institution", sa.String(length=120), nullable=False, server_default=""),
            sa.Column("last_four", sa.String(length=4), nullable=False, server_default=""),
            sa.Column("current_balance", sa.Numeric(14, 2), nullable=False, server_default="0.00"),
            sa.Column("credit_limit", sa.Numeric(14, 2), nullable=True),
            sa.Column("currency", sa.String(length=8), nullable=False, server_default="CAD"),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        )

    existing_tx_cols = {col["name"] for col in inspector.get_columns("transactions")}
    if "payment_method" not in existing_tx_cols:
        op.add_column(
            "transactions",
            sa.Column("payment_method", sa.String(length=32), nullable=False, server_default="debit"),
        )
    if "payment_account_id" not in existing_tx_cols:
        op.add_column(
            "transactions",
            sa.Column("payment_account_id", sa.String(length=36), nullable=True),
        )

    existing_tx_indexes = {idx["name"] for idx in inspector.get_indexes("transactions")}
    if "ix_transactions_payment_account_id" not in existing_tx_indexes:
        op.create_index("ix_transactions_payment_account_id", "transactions", ["payment_account_id"])


def downgrade() -> None:
    """Remove transaction payment columns and drop payment_accounts table."""
    op.drop_index("ix_transactions_payment_account_id", table_name="transactions")
    op.drop_column("transactions", "payment_account_id")
    op.drop_column("transactions", "payment_method")
    op.drop_table("payment_accounts")
