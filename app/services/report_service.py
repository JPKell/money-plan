"""
Purpose: Render print-ready HTML/CSS financial reports into PDFs via WeasyPrint and compute historical/projected multi-month analytics series.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_report_service.py
Invariants: All user strings are HTML-escaped prior to PDF conversion; all monetary math uses Decimal; tenant isolation enforced.
"""

from __future__ import annotations

import calendar
import html
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.repositories.debt_repository import DebtRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.investment_repository import InvestmentRepository
from app.repositories.savings_repository import SavingsRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.schemas.report import (
    MonthlyMetricPoint,
    MonthlySeriesResponse,
    PdfReportRequest,
)
from app.services.debt_service import DebtService
from app.services.income_service import IncomeService
from app.utils.errors import AuthorizationError, ValidationError
from app.utils.income_math import quantize_money


def _parse_ym(ym: str) -> tuple[int, int]:
    parts = ym.split("-")
    if len(parts) != 2:
        raise ValidationError(f"Invalid month format: {ym}", code="INVALID_MONTH")
    year, month = int(parts[0]), int(parts[1])
    if month < 1 or month > 12:
        raise ValidationError(f"Invalid month number: {ym}", code="INVALID_MONTH")
    return year, month


def _ym_to_index(ym: str) -> int:
    year, month = _parse_ym(ym)
    return year * 12 + (month - 1)


def _index_to_ym(idx: int) -> str:
    year = idx // 12
    month = (idx % 12) + 1
    return f"{year:04d}-{month:02d}"


def _month_bounds(ym: str) -> tuple[date, date]:
    year, month = _parse_ym(ym)
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def _is_numeric_cell(val: str | int | float) -> bool:
    return isinstance(val, (int, float))


def _format_cell(val: str | int | float, header: str, currency: str) -> tuple[str, str]:
    """Format a table cell value and return (escaped_html, css_classes)."""
    if isinstance(val, (int, float)):
        h_lower = header.lower()
        classes = ["num"]
        if val < 0:
            classes.append("neg")
        elif any(k in h_lower for k in ("remaining", "surplus", "net")) and val > 0:
            classes.append("pos")
        if any(k in h_lower for k in ("%", "pct", "apr", "rate", "funded")):
            return f"{val:,.2f}%", " ".join(classes)
        if any(k in h_lower for k in ("day", "count", "streak", "month")):
            formatted = f"{int(val):,}" if float(val).is_integer() else f"{val:,.2f}"
            return formatted, " ".join(classes)
        prefix = "$" if currency in {"CAD", "USD", "AUD", "NZD"} else f"{currency} "
        sign = "-" if val < 0 else ""
        return f"{sign}{prefix}{abs(val):,.2f}", " ".join(classes)
    text = html.escape(str(val))
    h_lower = header.lower()
    if h_lower == "status":
        lower = str(val).strip().lower()
        if lower in {"paid_off", "active"}:
            badge_cls = "badge-pos" if lower == "paid_off" else "badge-accent"
            return f'<span class="badge {badge_cls}">{text}</span>', ""
    if h_lower == "unsecured debt" and str(val).strip().lower() == "yes":
        return '<span class="badge badge-neg">Yes</span>', ""
    return text, ""


def render_report_html(payload: PdfReportRequest) -> str:
    """Render a styled print-ready HTML5 financial report document from structured sheets and KPIs."""
    generated_at = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
    title = html.escape(payload.title)
    subtitle = html.escape(payload.subtitle)
    period = html.escape(payload.period_label)
    member = html.escape(payload.member_name)
    currency = html.escape(payload.currency)

    meta_badges: list[str] = []
    if period:
        meta_badges.append(f'<span class="meta-pill">Period: {period}</span>')
    if member:
        meta_badges.append(f'<span class="meta-pill">Member: {member}</span>')
    meta_badges.append(f'<span class="meta-pill">Currency: {currency}</span>')
    meta_badges.append(f'<span class="meta-pill">Generated: {generated_at}</span>')

    kpi_html = ""
    if payload.kpis:
        cards = []
        for kpi in payload.kpis:
            tone_cls = f"kpi-{kpi.tone}"
            sub = (
                f'<div class="kpi-sub">{html.escape(kpi.sublabel)}</div>'
                if kpi.sublabel
                else ""
            )
            cards.append(
                f'<div class="kpi-card {tone_cls}">'
                f'<div class="kpi-label">{html.escape(kpi.label)}</div>'
                f'<div class="kpi-value">{html.escape(kpi.value)}</div>'
                f"{sub}"
                f"</div>"
            )
        kpi_html = f'<section class="kpi-grid">{"".join(cards)}</section>'

    sections_html: list[str] = []
    for idx, sheet in enumerate(payload.sheets):
        sheet_title = html.escape(sheet.name)
        if not sheet.rows:
            body_html = '<p class="empty-note">No records for this section in the selected period.</p>'
        else:
            head_cells = []
            for h in sheet.headers:
                h_lower = h.lower()
                align_cls = (
                    ' class="num"'
                    if any(
                        k in h_lower
                        for k in (
                            "amount",
                            "balance",
                            "planned",
                            "actual",
                            "remaining",
                            "value",
                            "payment",
                            "apr",
                            "interest",
                            "limit",
                            "target",
                            "current",
                            "funded",
                            "return",
                            "contrib",
                            "normalized",
                            "required",
                        )
                    )
                    else ""
                )
                head_cells.append(f"<th{align_cls}>{html.escape(h)}</th>")
            rows_html = []
            for row in sheet.rows:
                tds = []
                for c_idx, cell in enumerate(row):
                    header = sheet.headers[c_idx] if c_idx < len(sheet.headers) else ""
                    formatted, cls = _format_cell(cell, header, payload.currency)
                    cls_attr = f' class="{cls}"' if cls else ""
                    tds.append(f"<td{cls_attr}>{formatted}</td>")
                rows_html.append(f"<tr>{''.join(tds)}</tr>")
            body_html = (
                "<table>"
                f"<thead><tr>{''.join(head_cells)}</tr></thead>"
                f"<tbody>{''.join(rows_html)}</tbody>"
                "</table>"
            )
        sections_html.append(
            f'<section class="report-section">'
            f'<div class="section-header">'
            f'<span class="section-num">{idx + 1:02d}</span>'
            f"<h2>{sheet_title}</h2>"
            f"</div>"
            f"{body_html}"
            f"</section>"
        )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>{title}</title>
<style>
  @page {{
    size: letter;
    margin: 0.55in 0.55in 0.65in 0.55in;
    @bottom-left {{
      content: "Money Plan";
      font-family: "DejaVu Sans", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 8pt;
      color: #64748b;
    }}
    @bottom-right {{
      content: "Page " counter(page) " of " counter(pages);
      font-family: "DejaVu Sans", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 8pt;
      color: #64748b;
    }}
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    font-family: "DejaVu Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 9pt;
    line-height: 1.45;
    color: #0f172a;
    background: #ffffff;
  }}
  .hero {{
    background: linear-gradient(135deg, #0f172a 0%, #1e293b 60%, #0f766e 100%);
    color: #ffffff;
    border-radius: 10px;
    padding: 18px 22px;
    margin-bottom: 16px;
  }}
  .hero-brand {{
    font-size: 8pt;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #99f6e4;
    font-weight: 700;
    margin-bottom: 4px;
  }}
  .hero h1 {{
    margin: 0;
    font-size: 16pt;
    font-weight: 700;
    line-height: 1.2;
  }}
  .hero-sub {{
    margin: 5px 0 0 0;
    font-size: 8.8pt;
    color: #cbd5e1;
  }}
  .meta-row {{
    margin-top: 10px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }}
  .meta-pill {{
    display: inline-block;
    background: rgba(255, 255, 255, 0.14);
    border: 1px solid rgba(255, 255, 255, 0.22);
    border-radius: 999px;
    padding: 2px 9px;
    font-size: 7.5pt;
    color: #f8fafc;
  }}
  .kpi-grid {{
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 16px;
  }}
  .kpi-card {{
    flex: 1 1 22%;
    min-width: 120px;
    border: 1px solid #e2e8f0;
    border-top: 3px solid #334155;
    border-radius: 8px;
    padding: 9px 11px;
    background: #f8fafc;
  }}
  .kpi-positive {{ border-top-color: #10b981; }}
  .kpi-danger {{ border-top-color: #ef4444; }}
  .kpi-accent {{ border-top-color: #2563eb; }}
  .kpi-label {{
    font-size: 7.2pt;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #64748b;
    font-weight: 700;
  }}
  .kpi-value {{
    margin-top: 3px;
    font-size: 12pt;
    font-weight: 700;
    color: #0f172a;
    font-variant-numeric: tabular-nums;
  }}
  .kpi-sub {{
    margin-top: 2px;
    font-size: 7.4pt;
    color: #64748b;
  }}
  .report-section {{
    margin-bottom: 16px;
  }}
  .section-header {{
    display: flex;
    align-items: center;
    gap: 8px;
    border-bottom: 1.5px solid #cbd5e1;
    padding-bottom: 4px;
    margin-bottom: 8px;
    page-break-after: avoid;
    break-after: avoid;
  }}
  .section-num {{
    display: inline-block;
    background: #0f172a;
    color: #ffffff;
    font-size: 7.5pt;
    font-weight: 700;
    padding: 2px 6px;
    border-radius: 4px;
  }}
  .section-header h2 {{
    margin: 0;
    font-size: 11pt;
    font-weight: 700;
    color: #0f172a;
  }}
  table {{
    width: 100%;
    border-collapse: collapse;
    font-size: 8.2pt;
  }}
  thead {{
    display: table-header-group;
  }}
  tr {{
    page-break-inside: avoid;
    break-inside: avoid;
  }}
  th {{
    text-align: left;
    background: #f1f5f9;
    color: #334155;
    font-weight: 700;
    font-size: 7.4pt;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 6px 7px;
    border-bottom: 1.5px solid #cbd5e1;
  }}
  td {{
    padding: 5.5px 7px;
    border-bottom: 1px solid #e2e8f0;
    color: #1e293b;
    vertical-align: top;
  }}
  tbody tr:nth-child(even) {{
    background: #f8fafc;
  }}
  .num {{
    text-align: right;
    font-family: "DejaVu Sans Mono", ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }}
  .pos {{ color: #047857; font-weight: 600; }}
  .neg {{ color: #b91c1c; font-weight: 600; }}
  .badge {{
    display: inline-block;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 7pt;
    font-weight: 700;
    text-transform: uppercase;
  }}
  .badge-pos {{ background: #d1fae5; color: #065f46; }}
  .badge-accent {{ background: #dbeafe; color: #1e40af; }}
  .badge-neg {{ background: #fee2e2; color: #991b1b; }}
  .empty-note {{
    color: #64748b;
    font-style: italic;
    margin: 4px 0 8px 0;
  }}
</style>
</head>
<body>
  <header class="hero">
    <div class="hero-brand">Money Plan</div>
    <h1>{title}</h1>
    {f'<p class="hero-sub">{subtitle}</p>' if subtitle else ''}
    <div class="meta-row">{"".join(meta_badges)}</div>
  </header>
  {kpi_html}
  {"".join(sections_html)}
</body>
</html>
"""


def build_pdf_bytes(payload: PdfReportRequest) -> bytes:
    """Convert a structured PdfReportRequest into a styled PDF byte stream using WeasyPrint."""
    import weasyprint  # lazy import so pure HTML rendering tests work without native libs

    html_doc = render_report_html(payload)
    pdf_bytes = weasyprint.HTML(string=html_doc).write_pdf()
    if not isinstance(pdf_bytes, (bytes, bytearray)):
        raise ValidationError("Failed to generate PDF output.", code="PDF_GENERATION_FAILED")
    return bytes(pdf_bytes)


class ReportService:
    """Service layer computing multi-month historical + projected analytics series and HTML/PDF reports."""

    def __init__(self, db: Session) -> None:
        self._db = db

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's financial reports.")

    def get_monthly_series(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        start_month: str,
        end_month: str,
        anchor_month: str | None = None,
    ) -> MonthlySeriesResponse:
        """Return historical actuals (<= anchor_month) and projected curves (> anchor_month) across up to 25 months."""
        self._enforce_tenant(actor_user_id, target_user_id)
        start_idx = _ym_to_index(start_month)
        end_idx = _ym_to_index(end_month)
        if end_idx < start_idx:
            raise ValidationError(
                "end_month must be on or after start_month.", code="INVALID_MONTH_RANGE"
            )
        if end_idx - start_idx + 1 > 25:
            raise ValidationError(
                "Date range cannot exceed 25 months (up to 12 months past and 12 months future).",
                code="MONTH_RANGE_TOO_LARGE",
            )

        resolved_anchor = anchor_month or date.today().strftime("%Y-%m")
        anchor_idx = _ym_to_index(resolved_anchor)

        income_repo = IncomeRepository(self._db)
        income_svc = IncomeService(income_repo)
        plan_repo = SpendingPlanRepository(self._db)
        debt_repo = DebtRepository(self._db)
        savings_repo = SavingsRepository(self._db)
        inv_repo = InvestmentRepository(self._db)

        # Baseline cash flow & current balances at anchor month
        anchor_cf = income_svc.get_monthly_cash_flow(
            actor_user_id, target_user_id, resolved_anchor
        )
        normalized_income = quantize_money(anchor_cf.normalized_monthly_net_income)
        anchor_plan = plan_repo.get_plan_by_month(target_user_id, resolved_anchor)
        planned_expenses = Decimal("0.00")
        monthly_savings_plan = Decimal("0.00")
        if anchor_plan is not None:
            cats = plan_repo.list_categories(target_user_id, anchor_plan.id, include_archived=False)
            planned_expenses = quantize_money(sum((c.planned_amount for c in cats), Decimal("0.00")))
            monthly_savings_plan = quantize_money(
                sum((c.planned_amount for c in cats if c.type == "savings"), Decimal("0.00"))
            )

        active_debts = debt_repo.list_debts(target_user_id, active_only=True)
        base_debt = quantize_money(sum((d.balance for d in active_debts), Decimal("0.00")))
        monthly_debt_planned = quantize_money(
            sum((d.planned_payment for d in active_debts), Decimal("0.00"))
        )

        savings_goals = savings_repo.list_goals(target_user_id)
        base_savings = quantize_money(
            sum((g.current_amount for g in savings_goals), Decimal("0.00"))
        )

        holdings = inv_repo.list_holdings(target_user_id)
        base_investments = quantize_money(
            sum((h.current_value for h in holdings), Decimal("0.00"))
        )
        monthly_inv_contrib = quantize_money(
            sum((h.monthly_contribution for h in holdings), Decimal("0.00"))
        )

        # Amortization schedule for future debt projections
        future_schedule: list[Decimal] = []
        if active_debts and end_idx > anchor_idx:
            try:
                debt_svc = DebtService(debt_repo, income_svc, plan_repo)
                sim = debt_svc.simulate_portfolio(
                    actor_user_id, target_user_id, strategy="avalanche"
                )
                future_schedule = [quantize_money(s.remaining_balance) for s in sim.schedule]
            except ValidationError:
                future_schedule = []

        # Bulk-fetch historical paychecks, gig jobs, transactions across the past/anchor span
        hist_end_idx = min(end_idx, anchor_idx)
        paychecks_by_ym: dict[str, Decimal] = {}
        gigs_by_ym: dict[str, Decimal] = {}
        tx_by_ym: dict[str, Decimal] = {}
        if start_idx <= hist_end_idx:
            hist_start_date, _ = _month_bounds(_index_to_ym(start_idx))
            _, hist_end_date = _month_bounds(_index_to_ym(hist_end_idx))
            for pc in income_repo.list_paychecks(
                target_user_id, since_date=hist_start_date, until_date=hist_end_date
            ):
                ym = pc.pay_date.strftime("%Y-%m")
                paychecks_by_ym[ym] = paychecks_by_ym.get(ym, Decimal("0.00")) + quantize_money(
                    pc.net_amount
                )
            for gj in income_repo.list_gig_jobs(
                target_user_id, since_date=hist_start_date, until_date=hist_end_date
            ):
                ym = gj.job_date.strftime("%Y-%m")
                gigs_by_ym[ym] = gigs_by_ym.get(ym, Decimal("0.00")) + quantize_money(
                    gj.base_currency_amount
                )
            for tx in plan_repo.list_transactions(
                target_user_id, start_date=hist_start_date, end_date=hist_end_date
            ):
                ym = tx.date.strftime("%Y-%m")
                tx_by_ym[ym] = tx_by_ym.get(ym, Decimal("0.00")) + quantize_money(tx.amount)

        # Active fixed-monthly sources (fallback income when no paychecks recorded in a historical month)
        fixed_monthly_total = quantize_money(
            sum(
                (
                    s.fixed_monthly_amount or Decimal("0.00")
                    for s in income_repo.list_sources(target_user_id, active_only=True)
                    if s.pay_structure == "fixed_monthly"
                ),
                Decimal("0.00"),
            )
        )

        # Fallback planned expense baseline for future months
        anchor_expenses = quantize_money(tx_by_ym.get(resolved_anchor, Decimal("0.00")))
        future_expense_baseline = (
            planned_expenses if planned_expenses > Decimal("0.00") else anchor_expenses
        )

        points: list[MonthlyMetricPoint] = []
        for idx in range(start_idx, end_idx + 1):
            ym = _index_to_ym(idx)
            if idx <= anchor_idx:
                actual_inc = quantize_money(
                    paychecks_by_ym.get(ym, Decimal("0.00"))
                    + gigs_by_ym.get(ym, Decimal("0.00"))
                )
                if actual_inc == Decimal("0.00") and fixed_monthly_total > Decimal("0.00"):
                    actual_inc = fixed_monthly_total
                if idx == anchor_idx and actual_inc == Decimal("0.00"):
                    actual_inc = normalized_income
                exp = quantize_money(tx_by_ym.get(ym, Decimal("0.00")))
                debts_val = base_debt
                savings_val = base_savings
                inv_val = base_investments
                net_worth_val = quantize_money(savings_val + inv_val - debts_val)
                points.append(
                    MonthlyMetricPoint(
                        month_year=ym,
                        is_projected=False,
                        income=actual_inc,
                        expenses=exp,
                        debts=debts_val,
                        savings=savings_val,
                        investments=inv_val,
                        net_worth=net_worth_val,
                    )
                )
            else:
                ahead = idx - anchor_idx
                if future_schedule and ahead - 1 < len(future_schedule):
                    debts_val = future_schedule[ahead - 1]
                elif future_schedule:
                    debts_val = Decimal("0.00")
                else:
                    debts_val = quantize_money(
                        max(Decimal("0.00"), base_debt - monthly_debt_planned * ahead)
                    )
                savings_val = quantize_money(base_savings + monthly_savings_plan * ahead)
                inv_val = quantize_money(base_investments + monthly_inv_contrib * ahead)
                net_worth_val = quantize_money(savings_val + inv_val - debts_val)
                points.append(
                    MonthlyMetricPoint(
                        month_year=ym,
                        is_projected=True,
                        income=normalized_income,
                        expenses=future_expense_baseline,
                        debts=debts_val,
                        savings=savings_val,
                        investments=inv_val,
                        net_worth=net_worth_val,
                    )
                )

        return MonthlySeriesResponse(
            start_month=start_month,
            end_month=end_month,
            anchor_month=resolved_anchor,
            points=points,
        )
