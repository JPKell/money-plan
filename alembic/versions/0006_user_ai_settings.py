"""Add user_ai_settings table for per-user receipt AI endpoint configuration.

Revision ID: 0006_user_ai_settings
Revises: 0005_recurring_payments
Create Date: 2026-11-27
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0006_user_ai_settings"
down_revision = "0005_recurring_payments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the user_ai_settings table storing per-user AI provider preferences."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "user_ai_settings" not in existing_tables:
        op.create_table(
            "user_ai_settings",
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
            sa.Column(
                "ai_receipt_provider",
                sa.String(length=32),
                nullable=False,
                server_default="default",
            ),
            sa.Column("ai_base_url", sa.String(length=512), nullable=False, server_default=""),
            sa.Column("ai_vision_model", sa.String(length=120), nullable=False, server_default=""),
            sa.Column("ai_api_key_encrypted", sa.Text(), nullable=False, server_default=""),
            sa.Column("ai_api_key_hint", sa.String(length=32), nullable=False, server_default=""),
        )


def downgrade() -> None:
    """Drop the user_ai_settings table."""
    op.drop_table("user_ai_settings")
