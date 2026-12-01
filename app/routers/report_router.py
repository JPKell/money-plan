"""
Purpose: Expose thin HTTP endpoints for HTML-to-PDF financial report downloads and multi-month analytics series.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_report_service.py
Invariants: All endpoints require AuthContext and delegate report rendering and series computation to ReportService.
"""

from __future__ import annotations

import re
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.db import get_db
from app.schemas.auth import AuthContext
from app.schemas.report import MonthlySeriesResponse, PdfReportRequest
from app.services.auth_service import require_auth_context
from app.services.report_service import ReportService, build_pdf_bytes

router = APIRouter(prefix="/api/reports", tags=["reports"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


@router.post("/pdf")
def generate_pdf_report(payload: PdfReportRequest, auth: CurrentAuth) -> Response:
    """Render a styled HTML/CSS financial report into a downloadable PDF document."""
    _ = auth  # enforces authenticated caller
    pdf_bytes = build_pdf_bytes(payload)
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", payload.title.lower()).strip("-")[:60] or "report"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_slug}.pdf"'},
    )


@router.get("/monthly-series", response_model=MonthlySeriesResponse)
def get_monthly_series(
    auth: CurrentAuth,
    db: DbSession,
    start_month: Annotated[str, Query(pattern=r"^\d{4}-\d{2}$")],
    end_month: Annotated[str, Query(pattern=r"^\d{4}-\d{2}$")],
    anchor_month: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$")] = None,
) -> MonthlySeriesResponse:
    """Return historical actuals and future projected monthly metrics across start_month..end_month."""
    return ReportService(db).get_monthly_series(
        auth.actor_user_id,
        auth.actor_user_id,
        start_month=start_month,
        end_month=end_month,
        anchor_month=anchor_month,
    )
