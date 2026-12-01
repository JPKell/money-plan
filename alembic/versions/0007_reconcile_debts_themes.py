"""Add user theme preferences, debt-to-account linking, and transaction debt tracking.

Revision ID: 0007_reconcile_debts_themes
Revises: 0006_user_ai_settings
Create Date: 2026-12-01
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0007_reconcile_debts_themes"
down_revision = "0006_user_ai_settings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add user theme/color_mode, debts.payment_account_id, and transactions.debt_id/transaction_kind."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "theme" not in user_cols:
        op.add_column(
            "users",
            sa.Column("theme", sa.String(length=32), nullable=False, server_default="slate"),
        )
    if "color_mode" not in user_cols:
        op.add_column(
            "users",
            sa.Column("color_mode", sa.String(length=16), nullable=False, server_default="light"),
        )

    debt_cols = {c["name"] for c in inspector.get_columns("debts")}
    if "payment_account_id" not in debt_cols:
        op.add_column(
            "debts",
            sa.Column(
                "payment_account_id",
                sa.String(length=36),
                sa.ForeignKey("payment_accounts.id", ondelete="SET NULL"),
                nullable=True,
            ),
        )
        op.create_index("ix_debts_payment_account_id", "debts", ["payment_account_id"])

    tx_cols = {c["name"] for c in inspector.get_columns("transactions")}
    if "debt_id" not in tx_cols:
        op.add_column(
            "transactions",
            sa.Column(
                "debt_id",
                sa.String(length=36),
                sa.ForeignKey("debts.id", ondelete="SET NULL"),
                nullable=True,
            ),
        )
        op.create_index("ix_transactions_debt_id", "transactions", ["debt_id"])
    if "transaction_kind" not in tx_cols:
        op.add_column(
            "transactions",
            sa.Column(
                "transaction_kind",
                sa.String(length=24),
                nullable=False,
                server_default="expense",
            ),
        )


def downgrade() -> None:
    """Drop added columns for debt reconciliation, transaction kind, and user theme preferences."""
    op.drop_column("transactions", "transaction_kind")
    op.drop_index("ix_transactions_debt_id", table_name="transactions")
    op.drop_column("transactions", "debt_id")
    op.drop_index("ix_debts_payment_account_id", table_name="debts")
    op.drop_column("debts", "payment_account_id")
    op.drop_column("users", "color_mode")
    op.drop_column("users", "theme")
