"""Add user_notepads table for per-user persistent personal scratchpad notes.

Revision ID: 0003_user_notepads
Revises: 0002_payment_accounts
Create Date: 2026-11-25
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0003_user_notepads"
down_revision = "0002_payment_accounts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the user_notepads table with a unique user_id constraint."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "user_notepads" not in existing_tables:
        op.create_table(
            "user_notepads",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column(
                "user_id",
                sa.String(length=36),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
                unique=True,
                index=True,
            ),
            sa.Column("content", sa.Text(), nullable=False, server_default=""),
        )


def downgrade() -> None:
    """Drop the user_notepads table."""
    op.drop_table("user_notepads")
