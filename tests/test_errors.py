from app.utils.errors import (
    AuthError,
    AuthorizationError,
    ConflictError,
    DomainError,
    NotFoundError,
    ValidationError,
)


def test_domain_errors_serialize_machine_readable_codes() -> None:
    err = DomainError("CUSTOM_ERR", "Something went wrong", status_code=418)
    assert err.status_code == 418
    assert err.to_dict() == {"code": "CUSTOM_ERR", "message": "Something went wrong"}
    assert AuthError().status_code == 401
    assert AuthorizationError().status_code == 403
    assert NotFoundError().status_code == 404
    assert ConflictError().status_code == 409
    assert ValidationError().status_code == 422
