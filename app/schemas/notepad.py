"""
Purpose: Define Pydantic v2 schemas for per-user persistent notepad reads and updates.
Role: schema
Patterns: none
Tests: tests/test_notepad_service.py
Invariants: Content length is bounded to prevent oversized payloads; timestamps serialize cleanly.
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class NotepadUpdate(BaseModel):
    """Payload to save the authenticated user's full notepad content."""

    content: str = Field(default="", max_length=200_000)


class NotepadRead(BaseModel):
    """Serialized persistent notepad document for a user account."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    content: str
    created_at: datetime
    updated_at: datetime
