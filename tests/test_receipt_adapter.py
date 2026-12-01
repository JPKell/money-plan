import json
from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock

import pytest

from app.services.receipt_adapter import (
    MockReceiptAdapter,
    VisionLLMReceiptAdapter,
    build_receipt_adapter,
)
from app.utils.errors import DomainError


def test_mock_receipt_adapter_matches_user_active_categories() -> None:
    adapter = MockReceiptAdapter()
    res = adapter.extract(
        file_name="morning_coffee.jpg",
        content_base64="",
        active_categories=["Housing", "Dining Out / Coffee", "Groceries"],
    )
    assert res.merchant == "Corner Coffee Roasters"
    assert res.total_amount == Decimal("7.45")
    assert res.suggested_category == "Dining Out / Coffee"

    # When user removed Dining Out / Coffee, falls back to an active category
    res_trimmed = adapter.extract(
        file_name="morning_coffee.jpg",
        content_base64="",
        active_categories=["Custom Essentials"],
    )
    assert res_trimmed.suggested_category == "Custom Essentials"
    assert isinstance(build_receipt_adapter(), MockReceiptAdapter)


def test_vision_llm_receipt_adapter_requires_key_and_parses_response(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    empty_adapter = VisionLLMReceiptAdapter(api_key="")
    with pytest.raises(DomainError) as exc_info:
        empty_adapter.extract(
            file_name="receipt.jpg", content_base64="abc", active_categories=["Groceries"]
        )
    assert exc_info.value.code == "AI_KEY_MISSING"
    assert exc_info.value.status_code == 503

    mock_response = MagicMock()
    mock_response.raise_for_status.return_value = None
    mock_response.json.return_value = {
        "choices": [
            {
                "message": {
                    "content": json.dumps(
                        {
                            "merchant": "Fresh Market",
                            "date": "2026-11-24",
                            "total_amount": "48.90",
                            "currency": "USD",
                            "line_items": [{"description": "Produce", "amount": "48.90"}],
                            "suggested_category": "Groceries",
                            "confidence_score": "0.97",
                        }
                    )
                }
            }
        ]
    }
    captured_payload: dict[str, object] = {}

    def fake_post(*_args: object, **kwargs: object) -> MagicMock:
        captured_payload.update(kwargs.get("json", {}))  # type: ignore[arg-type]
        return mock_response

    monkeypatch.setattr("app.services.receipt_adapter.httpx.post", fake_post)

    adapter = VisionLLMReceiptAdapter(api_key="test-key", model="gpt-4o-mini")
    extracted = adapter.extract(
        file_name="fresh.jpg",
        content_base64="ZmFrZQ==",
        active_categories=["Groceries"],
        reference_date=date(2026, 11, 28),
    )
    assert extracted.merchant == "Fresh Market"
    assert extracted.total_amount == Decimal("48.90")
    assert extracted.suggested_category == "Groceries"

    messages = captured_payload["messages"]
    assert isinstance(messages, list)
    prompt_text = messages[0]["content"][0]["text"]
    assert "Today's date is 2026-11-28" in prompt_text
    assert "2026" in prompt_text

    monkeypatch.setenv("AI_RECEIPT_PROVIDER", "vision_llm")
    monkeypatch.setenv("AI_API_KEY", "test-key")
    assert isinstance(build_receipt_adapter(), VisionLLMReceiptAdapter)

    # Warmup sends minimal chat completion with extended timeout
    warmup_calls: list[dict[str, object]] = []

    def fake_warmup_post(*_args: object, **kwargs: object) -> MagicMock:
        warmup_calls.append(dict(kwargs))
        res = MagicMock()
        res.status_code = 200
        res.raise_for_status.return_value = None
        return res

    monkeypatch.setattr("app.services.receipt_adapter.httpx.post", fake_warmup_post)
    model_name, base_url, latency_ms = adapter.warmup()
    assert model_name == "gpt-4o-mini"
    assert base_url == "https://api.openai.com/v1"
    assert latency_ms >= 1
    assert len(warmup_calls) == 1
    assert warmup_calls[0]["timeout"].read >= 240.0  # type: ignore[union-attr]
