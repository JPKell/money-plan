"""
Purpose: Implement fail-closed JWT authentication, scrypt password hashing, and auth context resolution.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_auth_service.py
Invariants: Rejects all token issuance/verification if AUTH_SECRET is unset or blank.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import Depends, Header
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User
from app.repositories.user_repository import UserRepository
from app.schemas.auth import (
    AuthContext,
    LoginRequest,
    TokenPayload,
    TokenResponse,
    UserCreate,
    UserPreferencesUpdate,
    UserRead,
)
from app.utils.errors import AuthError, ConflictError

JWT_ALGORITHM = "HS256"
SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32


def _get_auth_secret() -> str:
    """Return configured AUTH_SECRET or fail closed with AuthError."""
    secret = os.environ.get("AUTH_SECRET", "").strip()
    if not secret:
        raise AuthError(
            message="Authentication service misconfigured: AUTH_SECRET is unset.",
            code="AUTH_SECRET_MISSING",
        )
    return secret


def hash_password(password: str) -> str:
    """Hash a plaintext password using salted scrypt."""
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=SCRYPT_DKLEN
    )
    salt_b64 = base64.b64encode(salt).decode("ascii")
    hash_b64 = base64.b64encode(derived).decode("ascii")
    return f"scrypt${salt_b64}${hash_b64}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored scrypt hash in constant time."""
    parts = stored_hash.split("$")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    try:
        salt = base64.b64decode(parts[1])
        expected = base64.b64decode(parts[2])
    except ValueError:
        return False
    derived = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=len(expected)
    )
    return hmac.compare_digest(derived, expected)


class AuthService:
    """Orchestrates registration, credential login, and fail-closed JWT token lifecycle."""

    def __init__(self, user_repo: UserRepository) -> None:
        self._users = user_repo

    def register(self, payload: UserCreate) -> TokenResponse:
        """Create a new user account and issue a bearer token."""
        secret = _get_auth_secret()
        existing = self._users.get_by_email(payload.email)
        if existing is not None:
            raise ConflictError("An account with this email already exists.", code="EMAIL_EXISTS")
        user = self._users.create(
            email=payload.email,
            display_name=payload.display_name,
            password_hash=hash_password(payload.password),
            role=payload.role,
            currency=payload.currency,
            timezone=payload.timezone,
        )
        token = self._issue_token(user, secret)
        return TokenResponse(access_token=token, user=UserRead.model_validate(user))

    def login(self, payload: LoginRequest) -> TokenResponse:
        """Verify email/password credentials and issue a signed JWT."""
        secret = _get_auth_secret()
        user = self._users.get_by_email(payload.email)
        if user is None or not verify_password(payload.password, user.password_hash):
            raise AuthError("Invalid email or password.", code="INVALID_CREDENTIALS")
        token = self._issue_token(user, secret)
        return TokenResponse(access_token=token, user=UserRead.model_validate(user))

    def update_preferences(self, user_id: str, payload: UserPreferencesUpdate) -> UserRead:
        """Persist theme and light/dark mode preferences onto the authenticated user's account."""
        user = self._users.get_by_id(user_id)
        if user is None:
            raise AuthError("Authenticated user no longer exists.", code="USER_NOT_FOUND")
        if payload.theme is not None:
            user.theme = payload.theme
        if payload.color_mode is not None:
            user.color_mode = payload.color_mode
        saved = self._users.save(user)
        return UserRead.model_validate(saved)

    def verify_token(self, token: str) -> AuthContext:
        """Decode and validate a bearer JWT, resolving the live User record."""
        secret = _get_auth_secret()
        try:
            raw = jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
            claims = TokenPayload.model_validate(raw)
        except Exception as exc:
            raise AuthError("Invalid or expired authentication token.", code="INVALID_TOKEN") from exc
        user = self._users.get_by_id(claims.sub)
        if user is None:
            raise AuthError("Authenticated user no longer exists.", code="USER_NOT_FOUND")
        return AuthContext(
            actor_user_id=user.id,
            email=user.email,
            role=user.role,  # type: ignore[arg-type]
            currency=user.currency,
            timezone=user.timezone,
        )

    @staticmethod
    def _issue_token(user: User, secret: str) -> str:
        ttl_minutes = int(os.environ.get("AUTH_TOKEN_TTL_MINUTES", "1440"))
        exp = int((datetime.now(UTC) + timedelta(minutes=ttl_minutes)).timestamp())
        claims = {"sub": user.id, "email": user.email, "role": user.role, "exp": exp}
        return jwt.encode(claims, secret, algorithm=JWT_ALGORITHM)


def require_auth_context(
    db: Annotated[Session, Depends(get_db)],
    authorization: Annotated[str | None, Header()] = None,
) -> AuthContext:
    """FastAPI dependency enforcing fail-closed Bearer JWT authentication."""
    # Check AUTH_SECRET first so misconfigured deployments fail closed even before header parsing.
    _get_auth_secret()
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AuthError("Missing Bearer authentication token.", code="MISSING_TOKEN")
    token = authorization[7:].strip()
    if not token:
        raise AuthError("Missing Bearer authentication token.", code="MISSING_TOKEN")
    service = AuthService(UserRepository(db))
    return service.verify_token(token)
