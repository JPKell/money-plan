"""
Purpose: Persist and query User records via parameterized SQLAlchemy statements.
Role: repository
Patterns: repository-pattern
Tests: tests/test_user_repository.py
Invariants: Emails are normalized to lowercase; queries never interpolate raw SQL.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User


class UserRepository:
    """Repository owning persistence for the `users` table."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_by_id(self, user_id: str) -> User | None:
        """Fetch a user by UUID primary key."""
        stmt = select(User).where(User.id == user_id)
        return self._db.execute(stmt).scalar_one_or_none()

    def get_by_email(self, email: str) -> User | None:
        """Fetch a user by normalized lowercase email address."""
        stmt = select(User).where(User.email == email.strip().lower())
        return self._db.execute(stmt).scalar_one_or_none()

    def create(
        self,
        *,
        email: str,
        display_name: str,
        password_hash: str,
        role: str = "member",
        currency: str = "CAD",
        timezone: str = "UTC",
    ) -> User:
        """Insert and commit a new User record."""
        user = User(
            email=email.strip().lower(),
            display_name=display_name.strip(),
            password_hash=password_hash,
            role=role,
            currency=currency.upper(),
            timezone=timezone,
        )
        self._db.add(user)
        self._db.commit()
        self._db.refresh(user)
        return user

    def save(self, user: User) -> User:
        """Commit mutations to an existing User record."""
        self._db.add(user)
        self._db.commit()
        self._db.refresh(user)
        return user
