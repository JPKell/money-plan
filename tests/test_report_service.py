from fastapi.testclient import TestClient

from app.schemas.report import PdfReportRequest, ReportKpiItem, ReportSheetInput
from app.services.report_service import render_report_html
from tests.conftest import register_and_get_headers


def test_render_report_html_escapes_and_formats_tables() -> None:
    payload = PdfReportRequest(
        title="Financial Report <Test>",
        subtitle="Range: 2026-09-01 to 2026-11-30",
        period_label="2026-09-01 to 2026-11-30",
        currency="CAD",
        member_name="Jordan & Co",
        kpis=[
            ReportKpiItem(label="Income", value="$4,500.00", sublabel="Actual", tone="positive"),
            ReportKpiItem(label="Outflow", value="$3,200.00", sublabel="Expenses", tone="danger"),
        ],
        sheets=[
            ReportSheetInput(
                name="Spending Categories",
                headers=["Category", "Planned", "Actual", "Remaining"],
                rows=[["Groceries <Home>", 600, 525.5, 74.5]],
            )
        ],
    )
    html_out = render_report_html(payload)
    assert "Financial Report &lt;Test&gt;" in html_out
    assert "Groceries &lt;Home&gt;" in html_out
    assert "Jordan &amp; Co" in html_out
    assert "$525.50" in html_out
    assert "@page" in html_out


def test_report_router_pdf_and_monthly_series(client: TestClient) -> None:
    headers, _ = register_and_get_headers(
        client, email="reports@example.com", display_name="Reports User"
    )

    # Seed income, expense, and debt data across months
    src = client.post(
        "/api/income/sources",
        headers=headers,
        json={
            "name": "Main Job",
            "pay_structure": "biweekly_variable",
            "projection_mode": "rolling_average",
        },
    )
    assert src.status_code == 201
    source_id = src.json()["id"]

    assert (
        client.post(
            "/api/income/paychecks",
            headers=headers,
            json={"income_source_id": source_id, "pay_date": "2026-10-15", "net_amount": "2200.00"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/income/paychecks",
            headers=headers,
            json={"income_source_id": source_id, "pay_date": "2026-11-15", "net_amount": "2400.00"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/spending-plan/transactions",
            headers=headers,
            json={"date": "2026-10-18", "amount": "410.25", "merchant": "Metro"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/spending-plan/transactions",
            headers=headers,
            json={"date": "2026-11-12", "amount": "325.00", "merchant": "Hydro"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/pressure-relief/debts",
            headers=headers,
            json={
                "creditor_name": "Visa Card",
                "debt_type": "credit_card",
                "balance": "1200.00",
                "apr": "19.99",
                "min_payment": "40.00",
                "planned_payment": "300.00",
            },
        ).status_code
        == 201
    )

    # Monthly series covering past + current + future
    series_res = client.get(
        "/api/reports/monthly-series",
        headers=headers,
        params={
            "start_month": "2026-10",
            "end_month": "2027-02",
            "anchor_month": "2026-11",
        },
    )
    assert series_res.status_code == 200
    body = series_res.json()
    assert len(body["points"]) == 5
    oct_pt = body["points"][0]
    nov_pt = body["points"][1]
    dec_pt = body["points"][2]
    assert oct_pt["month_year"] == "2026-10"
    assert oct_pt["is_projected"] is False
    assert oct_pt["income"] == "2200.00"
    assert oct_pt["expenses"] == "410.25"
    assert nov_pt["month_year"] == "2026-11"
    assert nov_pt["is_projected"] is False
    assert dec_pt["month_year"] == "2026-12"
    assert dec_pt["is_projected"] is True
    assert float(dec_pt["debts"]) < 1200.0

    # Range > 25 months rejected
    too_wide = client.get(
        "/api/reports/monthly-series",
        headers=headers,
        params={"start_month": "2024-01", "end_month": "2027-01"},
    )
    assert too_wide.status_code == 422

    # Generate PDF via WeasyPrint endpoint
    pdf_res = client.post(
        "/api/reports/pdf",
        headers=headers,
        json={
            "title": "Money Plan Report",
            "subtitle": "2026-11 Summary",
            "period_label": "2026-11-01 to 2026-11-30",
            "currency": "CAD",
            "member_name": "Reports User",
            "kpis": [
                {"label": "Total Income", "value": "$2,400.00", "tone": "positive"},
                {"label": "Total Outflow", "value": "$325.00", "tone": "danger"},
            ],
            "sheets": [
                {
                    "name": "Overview Summary",
                    "headers": ["Metric", "Value", "Notes"],
                    "rows": [["Actual Income", 2400, "Nov 2026"]],
                }
            ],
        },
    )
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"].startswith("application/pdf")
    assert pdf_res.content.startswith(b"%PDF-")
    assert len(pdf_res.content) > 500
