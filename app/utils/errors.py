"""
Purpose: Provide typed domain exceptions with machine-readable codes and HTTP status mappings.
Role: util
Patterns: structured-errors
Tests: tests/test_errors.py
Invariants: Never expose raw secrets, credentials, or internal stack traces in messages.
"""

from __future__ import annotations


class DomainError(Exception):
    """Base domain exception with machine-readable code and safe user-facing message."""

    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code

    def to_dict(self) -> dict[str, str]:
        """Serialize into a safe JSON error payload."""
        return {"code": self.code, "message": self.message}


class AuthError(DomainError):
    """Raised on authentication failures or missing auth configuration."""

    def __init__(self, message: str = "Authentication required.", code: str = "AUTH_ERROR") -> None:
        super().__init__(code=code, message=message, status_code=401)


class AuthorizationError(DomainError):
    """Raised when an actor attempts to access another tenant's resource without permission."""

    def __init__(
        self, message: str = "Forbidden: insufficient permissions.", code: str = "FORBIDDEN"
    ) -> None:
        super().__init__(code=code, message=message, status_code=403)


class NotFoundError(DomainError):
    """Raised when a requested domain record does not exist within the tenant scope."""

    def __init__(self, message: str = "Resource not found.", code: str = "NOT_FOUND") -> None:
        super().__init__(code=code, message=message, status_code=404)


class ConflictError(DomainError):
    """Raised on uniqueness violations or invalid state transitions."""

    def __init__(self, message: str = "Resource conflict.", code: str = "CONFLICT") -> None:
        super().__init__(code=code, message=message, status_code=409)


class ValidationError(DomainError):
    """Raised when domain invariants or financial constraints are violated."""

    def __init__(self, message: str = "Validation error.", code: str = "VALIDATION_ERROR") -> None:
        super().__init__(code=code, message=message, status_code=422)
