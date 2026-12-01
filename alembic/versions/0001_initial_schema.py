"""Initial Money Plan multi-user schema (all 16 relational tables).

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-11-23
"""

from __future__ import annotations

from alembic import op

import app.models  # noqa: F401
from app.db import Base

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create all initial Money Plan tables with constraints and indexes."""
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    """Drop all initial Money Plan tables cleanly in reverse FK order."""
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
