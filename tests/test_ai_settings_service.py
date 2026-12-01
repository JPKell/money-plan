"""
Purpose: Verify secret encryption/masking, per-user AI settings CRUD, adapter resolution, and tenant isolation.
Role: test
Patterns: contract-first-test
Tests: tests/test_ai_settings_service.py
Invariants: Stored API keys are encrypted at rest, never returned in plaintext, and strictly tenant-isolated.
"""

import pytest
from sqlalchemy.orm import Session

from app.repositories.ai_settings_repository import AISettingsRepository
from app.repositories.user_repository import UserRepository
from app.schemas.ai_settings import AISettingsUpdate
from app.services.ai_settings_service import AISettingsService
from app.services.receipt_adapter import MockReceiptAdapter, VisionLLMReceiptAdapter
from app.utils.errors import AuthorizationError
from app.utils.secret_box import decrypt_secret, encrypt_secret, mask_secret


def test_secret_box_roundtrip_and_masking(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTH_SECRET", "unit-test-secret-key-0123456789")
    token = encrypt_secret("sk-proj-supersecret1234")
    assert "supersecret" not in token
    assert decrypt_secret(token) == "sk-proj-supersecret1234"
    assert mask_secret("sk-proj-supersecret1234") == "sk-...1234"
    assert mask_secret("abc") == "••••"


def test_ai_settings_service_crud_resolution_and_tenant_isolation(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AUTH_SECRET", "unit-test-secret-key-0123456789")
    monkeypatch.setenv("AI_RECEIPT_PROVIDER", "mock")

    users = UserRepository(db_session)
    u1 = users.create(email="ai1@example.com", display_name="AI One", password_hash="x")
    u2 = users.create(email="ai2@example.com", display_name="AI Two", password_hash="x")

    repo = AISettingsRepository(db_session)
    svc = AISettingsService(repo)

    # Initial settings default to server default (mock)
    initial = svc.get_settings(u1.id, u1.id)
    assert initial.ai_receipt_provider == "default"
    assert initial.effective_provider == "mock"
    assert initial.has_api_key is False
    assert isinstance(svc.resolve_receipt_adapter(u1.id), MockReceiptAdapter)

    # Update to vision_llm with custom base URL, model, and API key
    updated = svc.update_settings(
        u1.id,
        u1.id,
        AISettingsUpdate(
            ai_receipt_provider="vision_llm",
            ai_base_url="http://localhost:11434/v1",
            ai_vision_model="llama3.2-vision",
            ai_api_key="sk-test-secret9999",
        ),
    )
    assert updated.ai_receipt_provider == "vision_llm"
    assert updated.effective_provider == "vision_llm"
    assert updated.ai_base_url == "http://localhost:11434/v1"
    assert updated.ai_vision_model == "llama3.2-vision"
    assert updated.has_api_key is True
    assert updated.api_key_hint == "sk-...9999"

    # Stored key in DB is encrypted (not plaintext)
    row = repo.get_by_user(u1.id)
    assert row is not None
    assert "sk-test-secret9999" not in row.ai_api_key_encrypted

    adapter = svc.resolve_receipt_adapter(u1.id)
    assert isinstance(adapter, VisionLLMReceiptAdapter)
    assert adapter._base_url == "http://localhost:11434/v1"
    assert adapter._model == "llama3.2-vision"
    assert adapter._api_key == "sk-test-secret9999"

    # Updating model without sending ai_api_key keeps existing key intact
    updated2 = svc.update_settings(
        u1.id,
        u1.id,
        AISettingsUpdate(
            ai_receipt_provider="vision_llm",
            ai_base_url="http://localhost:11434/v1",
            ai_vision_model="qwen2.5-vl",
        ),
    )
    assert updated2.has_api_key is True
    assert updated2.api_key_hint == "sk-...9999"

    # Clearing key removes stored secret
    cleared = svc.update_settings(
        u1.id,
        u1.id,
        AISettingsUpdate(
            ai_receipt_provider="vision_llm",
            ai_base_url="http://localhost:11434/v1",
            ai_vision_model="qwen2.5-vl",
            clear_api_key=True,
        ),
    )
    assert cleared.has_api_key is False
    assert cleared.api_key_hint == ""

    # User 2 remains on default mock and cannot read/modify User 1
    assert svc.get_settings(u2.id, u2.id).ai_receipt_provider == "default"
    with pytest.raises(AuthorizationError):
        svc.get_settings(u2.id, u1.id)
    with pytest.raises(AuthorizationError):
        svc.update_settings(u2.id, u1.id, AISettingsUpdate(ai_receipt_provider="mock"))
