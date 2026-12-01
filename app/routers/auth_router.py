"""
Purpose: Expose thin HTTP endpoints for user registration, login, and authenticated profile lookup.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_auth_router.py
Invariants: Delegates all credential and token workflows to AuthService; never logs secrets.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.user_repository import UserRepository
from app.schemas.auth import (
    AuthContext,
    LoginRequest,
    TokenResponse,
    UserCreate,
    UserPreferencesUpdate,
    UserRead,
)
from app.services.auth_service import AuthService, require_auth_context
from app.utils.errors import AuthError

router = APIRouter(prefix="/api/auth", tags=["auth"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register_user(payload: UserCreate, db: DbSession) -> TokenResponse:
    """Register a new user account and return a signed bearer token."""
    return AuthService(UserRepository(db)).register(payload)


@router.post("/login", response_model=TokenResponse)
def login_user(payload: LoginRequest, db: DbSession) -> TokenResponse:
    """Authenticate an existing user and return a signed bearer token."""
    return AuthService(UserRepository(db)).login(payload)


@router.get("/me", response_model=UserRead)
def get_me(auth: CurrentAuth, db: DbSession) -> UserRead:
    """Return the authenticated user's profile."""
    user = UserRepository(db).get_by_id(auth.actor_user_id)
    if user is None:
        raise AuthError("Authenticated user no longer exists.", code="USER_NOT_FOUND")
    return UserRead.model_validate(user)


@router.patch("/preferences", response_model=UserRead)
def update_preferences(
    payload: UserPreferencesUpdate, auth: CurrentAuth, db: DbSession
) -> UserRead:
    """Update the authenticated user's saved theme and color mode preferences."""
    return AuthService(UserRepository(db)).update_preferences(auth.actor_user_id, payload)
