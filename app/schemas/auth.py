"""
Purpose: Define Pydantic v2 authentication, identity, and tenant-context schemas.
Role: schema
Patterns: none
Tests: tests/test_auth.py
Invariants: Password hashes are never serialized in outbound UserRead DTOs.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

UserRole = Literal["member", "sponsee", "sponsor"]
ThemeId = Literal["slate", "ocean", "forest", "sunset", "plum", "rose", "sand", "indigo"]
ColorMode = Literal["light", "dark"]


class UserCreate(BaseModel):
    """Payload to register a new Money Plan application user."""

    email: EmailStr
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: UserRole = "member"
    currency: str = Field(default="CAD", min_length=3, max_length=8)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)


class LoginRequest(BaseModel):
    """Credentials payload for token login."""

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserRead(BaseModel):
    """Public user profile returned by authentication endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    email: EmailStr
    display_name: str
    role: UserRole
    currency: str
    timezone: str
    theme: ThemeId = "slate"
    color_mode: ColorMode = "light"
    created_at: datetime


class UserPreferencesUpdate(BaseModel):
    """Partial update payload for persisting user UI theme and light/dark mode preferences."""

    theme: ThemeId | None = None
    color_mode: ColorMode | None = None


class TokenPayload(BaseModel):
    """Decoded JWT claims identifying the authenticated user."""

    sub: str
    email: EmailStr
    role: UserRole
    exp: int


class TokenResponse(BaseModel):
    """Bearer access token response paired with the authenticated user profile."""

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserRead


class AuthContext(BaseModel):
    """Authenticated actor context enforced by every tenant-scoped endpoint."""

    actor_user_id: str
    email: EmailStr
    role: UserRole
    currency: str
    timezone: str
