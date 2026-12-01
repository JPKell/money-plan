"""
Purpose: Provide zero-dependency authenticated encryption and masking for user-supplied API keys using AUTH_SECRET.
Role: util
Patterns: none
Tests: tests/test_ai_settings_service.py
Invariants: Encrypt-then-MAC with per-value random nonces; never logs or exposes plaintext secrets; fails closed if AUTH_SECRET is unset.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets

from app.utils.errors import AuthError

_PREFIX = "sb1:"
_NONCE_LEN = 16
_MAC_LEN = 32


def _derive_keys() -> tuple[bytes, bytes]:
    raw_secret = os.environ.get("AUTH_SECRET", "").strip()
    if not raw_secret:
        raise AuthError(
            message="Secret encryption misconfigured: AUTH_SECRET is unset.",
            code="AUTH_SECRET_MISSING",
        )
    master = raw_secret.encode("utf-8")
    enc_key = hmac.new(master, b"money-plan:secret-box:enc:v1", hashlib.sha256).digest()
    mac_key = hmac.new(master, b"money-plan:secret-box:mac:v1", hashlib.sha256).digest()
    return enc_key, mac_key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    chunks: list[bytes] = []
    counter = 0
    total = 0
    while total < length:
        block = hmac.new(
            enc_key, nonce + counter.to_bytes(4, "big"), hashlib.sha256
        ).digest()
        chunks.append(block)
        total += len(block)
        counter += 1
    return b"".join(chunks)[:length]


def encrypt_secret(plaintext: str) -> str:
    """Encrypt a plaintext secret string into a versioned base64 token."""
    if not plaintext:
        return ""
    enc_key, mac_key = _derive_keys()
    nonce = secrets.token_bytes(_NONCE_LEN)
    data = plaintext.encode("utf-8")
    stream = _keystream(enc_key, nonce, len(data))
    ciphertext = bytes(a ^ b for a, b in zip(data, stream, strict=True))
    tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    encoded = base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")
    return f"{_PREFIX}{encoded}"


def decrypt_secret(token: str) -> str:
    """Verify MAC and decrypt a secret token previously created by encrypt_secret."""
    if not token:
        return ""
    if not token.startswith(_PREFIX):
        raise AuthError(message="Invalid stored secret format.", code="SECRET_CORRUPT")
    enc_key, mac_key = _derive_keys()
    raw = base64.urlsafe_b64decode(token[len(_PREFIX) :].encode("ascii"))
    if len(raw) < _NONCE_LEN + _MAC_LEN:
        raise AuthError(message="Truncated stored secret.", code="SECRET_CORRUPT")
    nonce = raw[:_NONCE_LEN]
    tag = raw[_NONCE_LEN : _NONCE_LEN + _MAC_LEN]
    ciphertext = raw[_NONCE_LEN + _MAC_LEN :]
    expected = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected):
        raise AuthError(message="Stored secret failed integrity check.", code="SECRET_CORRUPT")
    stream = _keystream(enc_key, nonce, len(ciphertext))
    plaintext = bytes(a ^ b for a, b in zip(ciphertext, stream, strict=True))
    return plaintext.decode("utf-8")


def mask_secret(plaintext: str) -> str:
    """Return a non-sensitive display hint for a stored API key (never exposes the key)."""
    cleaned = plaintext.strip()
    if not cleaned:
        return ""
    if len(cleaned) <= 8:
        return "••••"
    return f"{cleaned[:3]}...{cleaned[-4:]}"
