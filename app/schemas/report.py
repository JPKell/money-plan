"""
Purpose: Define Pydantic v2 schemas for HTML-to-PDF financial report generation and multi-month analytics series.
Role: schema
Patterns: none
Tests: tests/test_report_service.py
Invariants: All monetary analytics fields use Decimal; PDF report payload strictly validates strings/numbers.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class ReportKpiItem(BaseModel):
    """Highlighted KPI card displayed at the top of a generated PDF financial report."""

    label: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=80)
    sublabel: str = Field(default="", max_length=160)
    tone: Literal["neutral", "positive", "danger", "accent"] = "neutral"


class ReportSheetInput(BaseModel):
    """Single tabular section inside a financial report."""

    name: str = Field(min_length=1, max_length=120)
    headers: list[str] = Field(default_factory=list)
    rows: list[list[str | int | float]] = Field(default_factory=list)


class PdfReportRequest(BaseModel):
    """Structured financial report payload rendered into an HTML/CSS-styled PDF via WeasyPrint."""

    title: str = Field(min_length=1, max_length=200)
    subtitle: str = Field(default="", max_length=300)
    period_label: str = Field(default="", max_length=80)
    currency: str = Field(default="CAD", min_length=3, max_length=8)
    member_name: str = Field(default="", max_length=120)
    kpis: list[ReportKpiItem] = Field(default_factory=list)
    sheets: list[ReportSheetInput] = Field(default_factory=list)


class MonthlyMetricPoint(BaseModel):
    """Single YYYY-MM data point for the Overview multi-metric past/future chart."""

    month_year: str = Field(pattern=r"^\d{4}-\d{2}$")
    is_projected: bool = False
    income: Decimal
    expenses: Decimal
    debts: Decimal
    savings: Decimal
    investments: Decimal
    net_worth: Decimal


class MonthlySeriesResponse(BaseModel):
    """Ordered time-series of historical actuals and future projections across up to 25 months."""

    start_month: str
    end_month: str
    anchor_month: str
    points: list[MonthlyMetricPoint]
