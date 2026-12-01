"""
Purpose: Define Pydantic v2 DTOs for per-user Receipt AI settings reads and updates.
Role: schema
Patterns: none
Tests: tests/test_ai_settings_service.py
Invariants: Read responses never expose raw API keys (only has_api_key and masked api_key_hint).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ReceiptProvider = Literal["default", "mock", "vision_llm"]


class AISettingsUpdate(BaseModel):
    """Payload to update a user's receipt extraction AI provider settings."""

    ai_receipt_provider: ReceiptProvider = "default"
    ai_base_url: str = Field(default="", max_length=512)
    ai_vision_model: str = Field(default="", max_length=120)
    ai_api_key: str | None = Field(default=None, max_length=512)
    clear_api_key: bool = False


class AISettingsRead(BaseModel):
    """Serialized per-user AI settings with masked key metadata and effective provider."""

    ai_receipt_provider: ReceiptProvider
    ai_base_url: str
    ai_vision_model: str
    has_api_key: bool
    api_key_hint: str
    server_default_provider: Literal["mock", "vision_llm"]
    effective_provider: Literal["mock", "vision_llm"]


class AIWarmupRead(BaseModel):
    """Status response after warming up the user's configured receipt AI model."""

    status: Literal["ready", "mock"]
    provider: Literal["mock", "vision_llm"]
    model: str
    base_url: str
    latency_ms: int
    message: str
