"""
Purpose: Persist and retrieve per-user Receipt AI settings strictly scoped by user_id.
Role: repository
Patterns: repository-pattern
Tests: tests/test_ai_settings_service.py
Invariants: One UserAISettings row per user_id; every lookup scopes by user_id.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import UserAISettings


class AISettingsRepository:
    """SQLAlchemy repository for per-user AI provider configuration."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_by_user(self, user_id: str) -> UserAISettings | None:
        """Return the UserAISettings row for user_id, or None if not configured yet."""
        return self._db.execute(
            select(UserAISettings).where(UserAISettings.user_id == user_id)
        ).scalar_one_or_none()

    def upsert(
        self,
        user_id: str,
        *,
        ai_receipt_provider: str,
        ai_base_url: str,
        ai_vision_model: str,
        ai_api_key_encrypted: str,
        ai_api_key_hint: str,
    ) -> UserAISettings:
        """Create or update the UserAISettings row for user_id and commit."""
        row = self.get_by_user(user_id)
        if row is None:
            row = UserAISettings(
                user_id=user_id,
                ai_receipt_provider=ai_receipt_provider,
                ai_base_url=ai_base_url,
                ai_vision_model=ai_vision_model,
                ai_api_key_encrypted=ai_api_key_encrypted,
                ai_api_key_hint=ai_api_key_hint,
            )
            self._db.add(row)
        else:
            row.ai_receipt_provider = ai_receipt_provider
            row.ai_base_url = ai_base_url
            row.ai_vision_model = ai_vision_model
            row.ai_api_key_encrypted = ai_api_key_encrypted
            row.ai_api_key_hint = ai_api_key_hint
        self._db.commit()
        self._db.refresh(row)
        return row
