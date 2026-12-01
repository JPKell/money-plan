"""
Purpose: Orchestrate per-user Receipt AI settings CRUD and runtime Vision LLM / Mock adapter resolution.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_ai_settings_service.py
Invariants: Strictly tenant-scoped; API keys encrypted at rest and never returned in plaintext; custom URLs must use http(s).
"""

from __future__ import annotations

import os
from typing import Literal

from app.repositories.ai_settings_repository import AISettingsRepository
from app.schemas.ai_settings import AISettingsRead, AISettingsUpdate, AIWarmupRead, ReceiptProvider
from app.services.receipt_adapter import (
    DEFAULT_OPENAI_BASE_URL,
    DEFAULT_VISION_MODEL,
    MockReceiptAdapter,
    ReceiptExtractorProtocol,
    VisionLLMReceiptAdapter,
    build_receipt_adapter,
    get_server_default_provider,
)
from app.utils.errors import AuthorizationError, ValidationError
from app.utils.secret_box import decrypt_secret, encrypt_secret, mask_secret


class AISettingsService:
    """Service layer for per-user receipt AI configuration and adapter construction."""

    def __init__(self, repo: AISettingsRepository) -> None:
        self._repo = repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's AI settings.")

    @staticmethod
    def _validate_base_url(raw_url: str) -> str:
        cleaned = raw_url.strip().rstrip("/")
        if cleaned and not (cleaned.startswith("http://") or cleaned.startswith("https://")):
            raise ValidationError(
                "AI API Base URL must start with http:// or https://",
                code="INVALID_AI_BASE_URL",
            )
        return cleaned

    def _to_read(self, user_id: str) -> AISettingsRead:
        server_default: Literal["mock", "vision_llm"] = (
            "vision_llm" if get_server_default_provider() == "vision_llm" else "mock"
        )
        row = self._repo.get_by_user(user_id)
        if row is None:
            return AISettingsRead(
                ai_receipt_provider="default",
                ai_base_url="",
                ai_vision_model="",
                has_api_key=False,
                api_key_hint="",
                server_default_provider=server_default,
                effective_provider=server_default,
            )
        provider: ReceiptProvider = (
            row.ai_receipt_provider
            if row.ai_receipt_provider in ("default", "mock", "vision_llm")
            else "default"
        )
        effective: Literal["mock", "vision_llm"] = (
            server_default if provider == "default" else provider
        )
        return AISettingsRead(
            ai_receipt_provider=provider,
            ai_base_url=row.ai_base_url,
            ai_vision_model=row.ai_vision_model,
            has_api_key=bool(row.ai_api_key_encrypted),
            api_key_hint=row.ai_api_key_hint,
            server_default_provider=server_default,
            effective_provider=effective,
        )

    def get_settings(self, actor_user_id: str, target_user_id: str) -> AISettingsRead:
        """Return per-user AI settings with masked key status."""
        self._enforce_tenant(actor_user_id, target_user_id)
        return self._to_read(target_user_id)

    def update_settings(
        self, actor_user_id: str, target_user_id: str, payload: AISettingsUpdate
    ) -> AISettingsRead:
        """Upsert per-user AI provider, base URL, model, and encrypted API key."""
        self._enforce_tenant(actor_user_id, target_user_id)
        clean_url = self._validate_base_url(payload.ai_base_url)
        clean_model = payload.ai_vision_model.strip()

        existing = self._repo.get_by_user(target_user_id)
        enc_key = existing.ai_api_key_encrypted if existing else ""
        key_hint = existing.ai_api_key_hint if existing else ""

        if payload.clear_api_key:
            enc_key = ""
            key_hint = ""
        elif payload.ai_api_key is not None and payload.ai_api_key.strip():
            raw_key = payload.ai_api_key.strip()
            enc_key = encrypt_secret(raw_key)
            key_hint = mask_secret(raw_key)

        self._repo.upsert(
            target_user_id,
            ai_receipt_provider=payload.ai_receipt_provider,
            ai_base_url=clean_url,
            ai_vision_model=clean_model,
            ai_api_key_encrypted=enc_key,
            ai_api_key_hint=key_hint,
        )
        return self._to_read(target_user_id)

    def resolve_receipt_adapter(self, user_id: str) -> ReceiptExtractorProtocol:
        """Resolve the active receipt adapter for user_id, falling back to server default."""
        row = self._repo.get_by_user(user_id)
        if row is None or row.ai_receipt_provider == "default":
            return build_receipt_adapter()
        if row.ai_receipt_provider == "mock":
            return MockReceiptAdapter()

        # vision_llm configured by user
        user_key = decrypt_secret(row.ai_api_key_encrypted) if row.ai_api_key_encrypted else ""
        effective_key = user_key or os.environ.get("AI_API_KEY", "").strip()
        effective_base_url = (
            row.ai_base_url.strip()
            or os.environ.get("AI_BASE_URL", "").strip()
            or DEFAULT_OPENAI_BASE_URL
        )
        effective_model = (
            row.ai_vision_model.strip()
            or os.environ.get("AI_VISION_MODEL", DEFAULT_VISION_MODEL).strip()
            or DEFAULT_VISION_MODEL
        )
        is_custom_endpoint = effective_base_url.rstrip("/") != DEFAULT_OPENAI_BASE_URL
        return VisionLLMReceiptAdapter(
            api_key=effective_key,
            model=effective_model,
            base_url=effective_base_url,
            allow_empty_key=is_custom_endpoint,
        )

    def warmup_model(self, actor_user_id: str, target_user_id: str) -> AIWarmupRead:
        """Warm up the authenticated user's configured receipt AI model so it is loaded in memory."""
        self._enforce_tenant(actor_user_id, target_user_id)
        adapter = self.resolve_receipt_adapter(target_user_id)
        if isinstance(adapter, VisionLLMReceiptAdapter):
            model, base_url, latency_ms = adapter.warmup()
            secs = latency_ms / 1000.0
            return AIWarmupRead(
                status="ready",
                provider="vision_llm",
                model=model,
                base_url=base_url,
                latency_ms=latency_ms,
                message=f"Model {model} is warmed up and ready ({secs:.1f}s).",
            )
        return AIWarmupRead(
            status="mock",
            provider="mock",
            model="mock",
            base_url="",
            latency_ms=0,
            message="Mock / Demo extractor is active — no model warm-up needed.",
        )
