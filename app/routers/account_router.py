"""
Purpose: Expose thin HTTP endpoints for user payment accounts, cards, and cash wallets.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_account_router.py
Invariants: All endpoints require AuthContext and delegate business logic to AccountService.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.account_repository import AccountRepository
from app.schemas.account import PaymentAccountCreate, PaymentAccountRead, PaymentAccountUpdate
from app.schemas.auth import AuthContext
from app.services.account_service import AccountService
from app.services.auth_service import require_auth_context

router = APIRouter(prefix="/api/accounts", tags=["accounts"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


@router.post("", response_model=PaymentAccountRead, status_code=status.HTTP_201_CREATED)
def create_account(
    payload: PaymentAccountCreate, auth: CurrentAuth, db: DbSession
) -> PaymentAccountRead:
    """Create a new bank account, card, or cash wallet for the authenticated user."""
    svc = AccountService(AccountRepository(db))
    return svc.create_account(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("", response_model=list[PaymentAccountRead])
def list_accounts(
    auth: CurrentAuth,
    db: DbSession,
    include_inactive: Annotated[bool, Query()] = False,
) -> list[PaymentAccountRead]:
    """List payment accounts and cards belonging to the authenticated user."""
    svc = AccountService(AccountRepository(db))
    return svc.list_accounts(
        auth.actor_user_id, auth.actor_user_id, include_inactive=include_inactive
    )


@router.patch("/{account_id}", response_model=PaymentAccountRead)
def update_account(
    account_id: str, payload: PaymentAccountUpdate, auth: CurrentAuth, db: DbSession
) -> PaymentAccountRead:
    """Update a payment account's balance, credit limit, metadata, or active flag."""
    svc = AccountService(AccountRepository(db))
    return svc.update_account(auth.actor_user_id, auth.actor_user_id, account_id, payload)


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(account_id: str, auth: CurrentAuth, db: DbSession) -> Response:
    """Delete a payment account owned by the authenticated user."""
    svc = AccountService(AccountRepository(db))
    svc.delete_account(auth.actor_user_id, auth.actor_user_id, account_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
