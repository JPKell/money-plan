"""Add optional target payment_account_id to income_sources, paycheck_records, and gig_jobs.

Revision ID: 0008_income_target_accounts
Revises: 0007_reconcile_debts_themes
Create Date: 2026-12-04
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0008_income_target_accounts"
down_revision = "0007_reconcile_debts_themes"
branch_labels = None
depends_on = None

_TABLES = ("income_sources", "paycheck_records", "gig_jobs")


def upgrade() -> None:
    """Add nullable payment_account_id FK + index to income sources, paychecks, and gig jobs."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    for table in _TABLES:
        if table not in existing_tables:
            continue
        cols = {c["name"] for c in inspector.get_columns(table)}
        if "payment_account_id" not in cols:
            with op.batch_alter_table(table) as batch_op:
                batch_op.add_column(
                    sa.Column("payment_account_id", sa.String(length=36), nullable=True)
                )
                batch_op.create_foreign_key(
                    f"fk_{table}_payment_account_id",
                    "payment_accounts",
                    ["payment_account_id"],
                    ["id"],
                    ondelete="SET NULL",
                )
                batch_op.create_index(f"ix_{table}_payment_account_id", ["payment_account_id"])


def downgrade() -> None:
    """Drop payment_account_id columns and indexes from income tables."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    for table in reversed(_TABLES):
        if table not in existing_tables:
            continue
        cols = {c["name"] for c in inspector.get_columns(table)}
        if "payment_account_id" not in cols:
            continue
        fks = inspector.get_foreign_keys(table)
        indexes = {idx["name"] for idx in inspector.get_indexes(table)}
        with op.batch_alter_table(table) as batch_op:
            if f"ix_{table}_payment_account_id" in indexes:
                batch_op.drop_index(f"ix_{table}_payment_account_id")
            for fk in fks:
                if fk.get("constrained_columns") == ["payment_account_id"] and fk.get("name"):
                    batch_op.drop_constraint(fk["name"], type_="foreignkey")
            batch_op.drop_column("payment_account_id")
