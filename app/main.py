"""
Purpose: Assemble the FastAPI application, domain error handlers, CORS, healthcheck, and routers.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_health.py
Invariants: DomainError exceptions always map to structured JSON responses without leaking internals.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.db import check_db_health, get_db, init_db
from app.routers.account_router import router as account_router
from app.routers.ai_settings_router import router as ai_settings_router
from app.routers.auth_router import router as auth_router
from app.routers.credit_score_router import router as credit_score_router
from app.routers.debt_router import router as debt_router
from app.routers.income_router import router as income_router
from app.routers.notepad_router import router as notepad_router
from app.routers.recovery_router import router as recovery_router
from app.routers.recurring_payment_router import router as recurring_payment_router
from app.routers.report_router import router as report_router
from app.routers.spending_plan_router import router as spending_plan_router
from app.routers.sponsor_router import router as sponsor_router
from app.routers.suggestion_router import router as suggestion_router
from app.routers.wealth_router import router as wealth_router
from app.utils.errors import DomainError


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    yield


def create_app() -> FastAPI:
    """Create and configure the Money Plan FastAPI application instance."""
    application = FastAPI(
        title="Money Plan API",
        version="0.1.0",
        lifespan=_lifespan,
    )

    origins = [
        origin.strip()
        for origin in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",")
        if origin.strip()
    ]
    application.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.exception_handler(DomainError)
    async def _handle_domain_error(_request: Request, exc: DomainError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    @application.get("/api/health", tags=["health"])
    def health_check(db: Annotated[Session, Depends(get_db)]) -> dict[str, str]:
        """Verify HTTP readiness and database connectivity."""
        check_db_health(db)
        return {"status": "ok", "database": "ok"}

    application.include_router(auth_router)
    application.include_router(ai_settings_router)
    application.include_router(account_router)
    application.include_router(credit_score_router)
    application.include_router(income_router)
    application.include_router(spending_plan_router)
    application.include_router(recurring_payment_router)
    application.include_router(debt_router)
    application.include_router(wealth_router)
    application.include_router(recovery_router)
    application.include_router(sponsor_router)
    application.include_router(suggestion_router)
    application.include_router(notepad_router)
    application.include_router(report_router)
    return application


app = create_app()
