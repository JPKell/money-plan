"""
Purpose: Isolate AI receipt extraction behind a mockable Vision LLM adapter protocol supporting OpenAI and custom/local vision endpoints.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_receipt_adapter.py
Invariants: Local/test runs execute deterministically with zero external network calls via MockReceiptAdapter.
"""

from __future__ import annotations

import json
import os
import re
import time
from datetime import date
from decimal import Decimal
from typing import Protocol

import httpx

from app.schemas.spending_plan import ReceiptExtraction, ReceiptLineItem
from app.utils.errors import DomainError

DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"
DEFAULT_VISION_MODEL = "gpt-4o-mini"
DEFAULT_AI_TIMEOUT_SECONDS = 240.0


def _get_ai_timeout() -> httpx.Timeout:
    """Build httpx Timeout allowing cold-loading local/remote models up to 4 minutes."""
    raw = os.environ.get("AI_REQUEST_TIMEOUT_SECONDS", "").strip()
    try:
        total = max(30.0, float(raw)) if raw else DEFAULT_AI_TIMEOUT_SECONDS
    except ValueError:
        total = DEFAULT_AI_TIMEOUT_SECONDS
    return httpx.Timeout(timeout=total, connect=20.0)


class ReceiptExtractorProtocol(Protocol):
    """Adapter interface for extracting structured JSON receipts from uploaded files."""

    def extract(
        self,
        *,
        file_name: str,
        content_base64: str,
        active_categories: list[str],
        reference_date: date | None = None,
    ) -> ReceiptExtraction:
        """Extract merchant, date, totals, line items, and suggested category."""


class MockReceiptAdapter:
    """Deterministic local fixture adapter for offline dev and automated tests."""

    def extract(
        self,
        *,
        file_name: str,
        content_base64: str,
        active_categories: list[str],
        reference_date: date | None = None,
    ) -> ReceiptExtraction:
        """Return a deterministic structured receipt matching the user's active categories."""
        _ = content_base64
        today = reference_date or date.today()
        low = file_name.lower()
        if "coffee" in low or "cafe" in low:
            merchant = "Corner Coffee Roasters"
            total = Decimal("7.45")
            items = [ReceiptLineItem(description="Drip Coffee & Muffin", amount=Decimal("7.45"))]
            preferred = "Dining Out / Coffee"
        elif "pharmacy" in low or "med" in low:
            merchant = "Neighborhood Pharmacy"
            total = Decimal("24.80")
            items = [ReceiptLineItem(description="Prescription Copay", amount=Decimal("24.80"))]
            preferred = "Medical/Pharmacy & Copays"
        else:
            merchant = "Green Valley Market"
            total = Decimal("64.25")
            items = [
                ReceiptLineItem(description="Produce & Staples", amount=Decimal("42.10")),
                ReceiptLineItem(description="Household Items", amount=Decimal("22.15")),
            ]
            preferred = "Groceries"

        suggested = _pick_active_category(preferred, active_categories)
        return ReceiptExtraction(
            merchant=merchant,
            date=today,
            total_amount=total,
            currency="CAD",
            line_items=items,
            suggested_category=suggested,
            confidence_score=Decimal("0.94"),
        )


def _pick_active_category(preferred: str, active_categories: list[str]) -> str:
    if not active_categories:
        return preferred
    for cat in active_categories:
        if cat.lower() == preferred.lower():
            return cat
    keyword = preferred.split()[0].lower()
    for cat in active_categories:
        if keyword in cat.lower():
            return cat
    return active_categories[0]


def _detect_data_url(file_name: str, content_base64: str) -> str:
    cleaned = content_base64.strip()
    if cleaned.startswith("data:"):
        return cleaned
    low = file_name.lower()
    if low.endswith(".png") or cleaned.startswith("iVBORw0KGgo"):
        mime = "image/png"
    elif low.endswith(".webp") or cleaned.startswith("UklGR"):
        mime = "image/webp"
    elif low.endswith(".gif") or cleaned.startswith("R0lGOD"):
        mime = "image/gif"
    elif low.endswith(".pdf") or cleaned.startswith("JVBERi0"):
        mime = "application/pdf"
    else:
        mime = "image/jpeg"
    return f"data:{mime};base64,{cleaned}"


def _extract_json_object(raw_content: str) -> dict[str, object]:
    text = raw_content.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, flags=re.DOTALL | re.IGNORECASE)
    if fence:
        text = fence.group(1)
    elif not text.startswith("{"):
        brace = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if brace:
            text = brace.group(0)
    parsed = json.loads(text)
    if not isinstance(parsed, dict):
        raise ValueError("Model response was not a JSON object.")
    return parsed


class VisionLLMReceiptAdapter:
    """OpenAI-compatible Vision LLM adapter returning strict ReceiptExtraction JSON."""

    def __init__(
        self,
        *,
        api_key: str,
        model: str = DEFAULT_VISION_MODEL,
        base_url: str = DEFAULT_OPENAI_BASE_URL,
        allow_empty_key: bool = False,
    ) -> None:
        self._api_key = api_key.strip()
        self._model = model.strip() or DEFAULT_VISION_MODEL
        self._base_url = (base_url.strip() or DEFAULT_OPENAI_BASE_URL).rstrip("/")
        self._allow_empty_key = allow_empty_key

    def extract(
        self,
        *,
        file_name: str,
        content_base64: str,
        active_categories: list[str],
        reference_date: date | None = None,
    ) -> ReceiptExtraction:
        """Invoke Vision LLM with active categories and today's date in prompt context."""
        if not self._api_key and not self._allow_empty_key:
            raise DomainError(
                "AI_KEY_MISSING",
                "Vision LLM API key is not configured. Add one in Settings.",
                status_code=503,
            )
        today = reference_date or date.today()
        today_iso = today.isoformat()
        cat_list = ", ".join(active_categories) if active_categories else "Groceries"
        prompt = (
            f"Today's date is {today_iso} (current year: {today.year}). "
            "Extract receipt fields as strict JSON with keys: merchant (string), "
            f"date (YYYY-MM-DD; read the exact date printed on the receipt, if the year is omitted assume {today.year}, and if the date is missing or unreadable use {today_iso} — do not guess an older year), "
            "total_amount (decimal number), "
            "currency (3-letter code like CAD or USD), line_items ([{description, amount}]), "
            f"suggested_category (choose ONLY from: [{cat_list}]), "
            f"confidence_score (decimal 0 to 1). Filename: {file_name}."
        )
        image_url = _detect_data_url(file_name, content_base64)
        base_messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": image_url}},
                ],
            }
        ]
        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"

        payload: dict[str, object] = {
            "model": self._model,
            "response_format": {"type": "json_object"},
            "messages": base_messages,
        }
        timeout = _get_ai_timeout()
        try:
            resp = httpx.post(
                f"{self._base_url}/chat/completions",
                headers=headers,
                json=payload,
                timeout=timeout,
            )
            # Some local/open-source endpoints reject response_format=json_object with 400
            if resp.status_code == 400:
                payload.pop("response_format", None)
                resp = httpx.post(
                    f"{self._base_url}/chat/completions",
                    headers=headers,
                    json=payload,
                    timeout=timeout,
                )
            resp.raise_for_status()
            raw_content = resp.json()["choices"][0]["message"]["content"]
            parsed = _extract_json_object(str(raw_content))
            if not parsed.get("date"):
                parsed["date"] = today_iso
            if not parsed.get("currency"):
                parsed["currency"] = "CAD"
            if parsed.get("confidence_score") is None:
                parsed["confidence_score"] = "0.85"
            if parsed.get("line_items") is None:
                parsed["line_items"] = []
            return ReceiptExtraction.model_validate(parsed)
        except Exception as exc:
            raise DomainError(
                "RECEIPT_EXTRACTION_FAILED",
                f"Failed to extract receipt via Vision LLM: {exc}",
                status_code=502,
            ) from exc

    def warmup(self) -> tuple[str, str, int]:
        """Send a tiny chat completion so the remote/local server pre-loads the model into memory."""
        if not self._api_key and not self._allow_empty_key:
            raise DomainError(
                "AI_KEY_MISSING",
                "Vision LLM API key is not configured. Add one in Settings.",
                status_code=503,
            )
        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        payload: dict[str, object] = {
            "model": self._model,
            "messages": [{"role": "user", "content": "ok"}],
            "max_tokens": 1,
        }
        timeout = _get_ai_timeout()
        started = time.monotonic()
        try:
            resp = httpx.post(
                f"{self._base_url}/chat/completions",
                headers=headers,
                json=payload,
                timeout=timeout,
            )
            if resp.status_code == 400:
                payload.pop("max_tokens", None)
                resp = httpx.post(
                    f"{self._base_url}/chat/completions",
                    headers=headers,
                    json=payload,
                    timeout=timeout,
                )
            resp.raise_for_status()
            latency_ms = max(1, int((time.monotonic() - started) * 1000))
            return self._model, self._base_url, latency_ms
        except Exception as exc:
            raise DomainError(
                "AI_WARMUP_FAILED",
                f"Failed to warm up model '{self._model}' at {self._base_url}: {exc}",
                status_code=502,
            ) from exc


def get_server_default_provider() -> str:
    """Return normalized server-default receipt provider ('mock' or 'vision_llm')."""
    provider = os.environ.get("AI_RECEIPT_PROVIDER", "mock").strip().lower()
    return "vision_llm" if provider == "vision_llm" else "mock"


def build_receipt_adapter() -> ReceiptExtractorProtocol:
    """Instantiate the server-default receipt adapter (defaults to MockReceiptAdapter)."""
    if get_server_default_provider() == "vision_llm":
        base_url = os.environ.get("AI_BASE_URL", "").strip() or DEFAULT_OPENAI_BASE_URL
        return VisionLLMReceiptAdapter(
            api_key=os.environ.get("AI_API_KEY", "").strip(),
            model=os.environ.get("AI_VISION_MODEL", DEFAULT_VISION_MODEL).strip(),
            base_url=base_url,
            allow_empty_key=base_url.rstrip("/") != DEFAULT_OPENAI_BASE_URL,
        )
    return MockReceiptAdapter()
