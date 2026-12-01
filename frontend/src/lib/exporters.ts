/**
 * Purpose: Generate multi-sheet Excel (.xls SpreadsheetML), binary PDF 1.4 (.pdf), and plain-text (.txt) financial reports.
 * Role: util
 * Patterns: none
 * Tests: frontend/tests/exporters.test.ts
 * Invariants: Pure zero-dependency report generators; safely escapes XML and PDF syntax; never leaks credentials.
 */

import type {
  AmortizationSchedule,
  DebtRead,
  GigJobRead,
  GrowthProjection,
  IncomeSourceRead,
  InvestmentHoldingRead,
  MonthlyCashFlowSummary,
  NetWorthSnapshot,
  PaycheckRead,
  PaymentAccountRead,
  SavingsGoalRead,
  SolvencySummary,
  SpendingPlanRead,
  StreakSummary,
  TransactionRead,
  TriggerPatternSummary,
} from "../types/api";

export type ReportScope =
  | "all"
  | "categories"
  | "income"
  | "expenses"
  | "debts"
  | "savings"
  | "investments"
  | "recovery";

export interface ReportSheet {
  name: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface FinancialExportData {
  monthYear: string;
  currency: string;
  displayName?: string;
  cashFlow: MonthlyCashFlowSummary | null;
  incomeSources: IncomeSourceRead[];
  paychecks: PaycheckRead[];
  gigJobs: GigJobRead[];
  plan: SpendingPlanRead | null;
  transactions: TransactionRead[];
  accounts?: PaymentAccountRead[];
  debts: DebtRead[];
  solvency: SolvencySummary | null;
  amortization: AmortizationSchedule | null;
  netWorth: NetWorthSnapshot | null;
  savingsGoals: SavingsGoalRead[];
  investments: InvestmentHoldingRead[];
  growthProjection: GrowthProjection | null;
  streaks: StreakSummary | null;
  triggerSummary: TriggerPatternSummary | null;
}

function num(val: string | number | null | undefined): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function sanitizeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Sheet";
}

export function buildFinancialReportSheets(
  data: FinancialExportData,
  scope: ReportScope = "all",
): ReportSheet[] {
  const activeCategories = (data.plan?.categories ?? []).filter((c) => !c.is_archived);
  const activeById = new Map(activeCategories.map((c) => [c.id, c]));
  const activeByName = new Map<string, (typeof activeCategories)[number]>();
  for (const cat of activeCategories) {
    const norm = cat.name.trim().toLowerCase();
    if (norm && !activeByName.has(norm)) activeByName.set(norm, cat);
  }

  const spentByCategory = new Map<string, number>();
  const extraNamedSpent = new Map<string, { name: string; total: number }>();
  let uncategorizedSpent = 0;
  for (const tx of data.transactions) {
    const amt = num(tx.amount);
    if (tx.category_id && activeById.has(tx.category_id)) {
      spentByCategory.set(tx.category_id, (spentByCategory.get(tx.category_id) ?? 0) + amt);
    } else {
      const txCatName = tx.category_name?.trim() ?? "";
      const byName = txCatName ? activeByName.get(txCatName.toLowerCase()) : undefined;
      if (byName) {
        spentByCategory.set(byName.id, (spentByCategory.get(byName.id) ?? 0) + amt);
      } else if (txCatName) {
        const key = txCatName.toLowerCase();
        const cur = extraNamedSpent.get(key);
        extraNamedSpent.set(key, { name: cur?.name ?? txCatName, total: (cur?.total ?? 0) + amt });
      } else {
        uncategorizedSpent += amt;
      }
    }
  }

  const totalExpenses = data.transactions.reduce((acc, tx) => acc + num(tx.amount), 0);
  const activeDebts = data.debts.filter((d) => d.status === "active");
  const totalDebtBalance = activeDebts.reduce((acc, d) => acc + num(d.balance), 0);

  const overviewSheet: ReportSheet = {
    name: "Overview Summary",
    headers: ["Metric", "Value", "Notes"],
    rows: [
      ["Active Month", data.monthYear, data.currency],
      ["Normalized Monthly Net Income", num(data.cashFlow?.normalized_monthly_net_income), "Across all active streams"],
      ["Actual Monthly Income", num(data.cashFlow?.actual_monthly_income), `Recorded in ${data.monthYear}`],
      ["Total Monthly Expenses", num(totalExpenses), `${data.transactions.length} transaction(s)`],
      ["Net Monthly Cash Flow", num(data.cashFlow?.net_monthly_cash_flow), "Normalized income minus expenses"],
      ["Total Planned Allocations", num(data.plan?.total_planned_allocations), `${activeCategories.length} active categories`],
      ["Unallocated Surplus", num(data.plan?.unallocated_surplus), "Available for savings/debt/investments"],
      ["Total Active Unsecured Debt", num(totalDebtBalance), `${activeDebts.length} active account(s)`],
      ["Total Savings", num(data.netWorth?.total_savings), `${data.savingsGoals.length} goal(s)`],
      ["Total Investments", num(data.netWorth?.total_investments), `${data.investments.length} holding(s)`],
      ["Unified Net Worth", num(data.netWorth?.net_worth), "Savings + investments - debt"],
      ["Zero-Debting Streak (Days)", data.streaks?.current_streak_days ?? 0, `Longest: ${data.streaks?.longest_streak_days ?? 0} days`],
    ],
  };

  const categoryRows: Array<Array<string | number>> = activeCategories.map((cat) => {
    const planned = num(cat.planned_amount);
    const actual = num(spentByCategory.get(cat.id) ?? 0);
    const variance = num(planned - actual);
    return [cat.name, cat.type, planned, actual, variance];
  });
  for (const entry of extraNamedSpent.values()) {
    categoryRows.push([entry.name, "other", 0, num(entry.total), num(-entry.total)]);
  }
  if (uncategorizedSpent > 0) {
    categoryRows.push(["Uncategorized", "other", 0, num(uncategorizedSpent), num(-uncategorizedSpent)]);
  }
  const categoriesSheet: ReportSheet = {
    name: "Spending Categories",
    headers: ["Category", "Type", "Planned", `Actual (${data.monthYear})`, "Remaining"],
    rows: categoryRows,
  };

  const incomeRows: Array<Array<string | number>> = [
    ...(data.cashFlow?.streams ?? []).map((s) => [
      "Stream",
      s.name,
      s.pay_structure,
      s.projection_mode,
      num(s.normalized_monthly_net),
      num(s.actual_month_total),
    ]),
    ...data.paychecks.map((p) => [
      "Paycheck",
      p.pay_date,
      p.hours_worked ? `${p.hours_worked} hrs` : "",
      "net",
      num(p.net_amount),
      num(p.net_amount),
    ]),
    ...data.gigJobs.map((g) => [
      "Gig / Bit Work",
      g.label,
      g.job_date,
      g.currency,
      num(g.base_currency_amount),
      num(g.base_currency_amount),
    ]),
  ];
  const incomeSheet: ReportSheet = {
    name: "Income Report",
    headers: ["Entry Type", "Name / Date", "Detail", "Mode / Currency", "Normalized", "Actual"],
    rows: incomeRows,
  };

  const catNameById = new Map(activeCategories.map((c) => [c.id, c.name]));
  const accNameById = new Map((data.accounts ?? []).map((a) => [a.id, a.name]));
  const expensesSheet: ReportSheet = {
    name: "Expenses Report",
    headers: ["Date", "Merchant", "Category", "Payment Method", "Account", "Amount", "Unsecured Debt", "Notes"],
    rows: data.transactions.map((tx) => [
      tx.date,
      tx.merchant || "Expense",
      tx.category_id
        ? (catNameById.get(tx.category_id) ?? tx.category_name ?? "Category")
        : (tx.category_name ?? "Uncategorized"),
      tx.payment_method || "debit",
      tx.payment_account_id ? (accNameById.get(tx.payment_account_id) ?? "") : "",
      num(tx.amount),
      tx.is_unsecured_debt ? "Yes" : "No",
      tx.notes || "",
    ]),
  };

  const accountsSheet: ReportSheet = {
    name: "Accounts & Cards",
    headers: ["Account Name", "Type", "Institution", "Last 4", "Balance", "Credit Limit", "Status"],
    rows: (data.accounts ?? []).map((a) => [
      a.name,
      a.account_type,
      a.institution,
      a.last_four,
      num(a.current_balance),
      a.credit_limit !== null ? num(a.credit_limit) : 0,
      a.is_active ? "active" : "inactive",
    ]),
  };

  const debtsSheet: ReportSheet = {
    name: "Debts Report",
    headers: [
      "Creditor",
      "Type",
      "Status",
      "Balance",
      "APR %",
      "Est Monthly Interest",
      "Min Payment",
      "Planned Payment",
    ],
    rows: data.debts.map((d) => {
      const estInt = num((Number(d.balance) * Number(d.apr)) / 100 / 12);
      return [
        d.creditor_name,
        d.debt_type,
        d.status,
        num(d.balance),
        num(d.apr),
        estInt,
        num(d.min_payment),
        num(d.planned_payment),
      ];
    }),
  };

  const savingsSheet: ReportSheet = {
    name: "Savings & Goals",
    headers: ["Goal Name", "Type", "Current", "Target", "% Funded", "Remaining", "Required / Mo"],
    rows: data.savingsGoals.map((g) => [
      g.name,
      g.goal_type,
      num(g.current_amount),
      num(g.target_amount),
      num(g.percent_funded),
      num(g.remaining_amount),
      g.required_monthly_savings ? num(g.required_monthly_savings) : 0,
    ]),
  };

  const investmentsSheet: ReportSheet = {
    name: "Investments",
    headers: ["Account", "Ticker", "Asset Class", "Current Value", "Return %", "Monthly Contrib"],
    rows: data.investments.map((h) => [
      h.account_name,
      h.ticker_or_label,
      h.asset_class,
      num(h.current_value),
      num(h.expected_annual_return_pct),
      num(h.monthly_contribution),
    ]),
  };

  const recoverySheet: ReportSheet = {
    name: "Recovery Report",
    headers: ["Metric", "Value"],
    rows: [
      ["Current Zero-Debting Streak (Days)", data.streaks?.current_streak_days ?? 0],
      ["Longest Zero-Debting Streak (Days)", data.streaks?.longest_streak_days ?? 0],
      ["Month Abstinent Days", data.streaks?.month_summary.abstinent_days ?? 0],
      ["Month Lapse Days", data.streaks?.month_summary.lapse_days ?? 0],
      ["Triggers Logged (Window)", data.triggerSummary?.total_triggers ?? 0],
      ["Urge-to-Spend Conversion Rate", num((Number(data.triggerSummary?.urge_to_spend_conversion_rate ?? 0)) * 100)],
      ["Average Urge Intensity", num(data.triggerSummary?.average_urge_intensity)],
    ],
  };

  switch (scope) {
    case "categories":
      return [categoriesSheet];
    case "income":
      return [incomeSheet];
    case "expenses":
      return [expensesSheet, categoriesSheet];
    case "debts":
      return [debtsSheet];
    case "savings":
      return [savingsSheet];
    case "investments":
      return [investmentsSheet];
    case "recovery":
      return [recoverySheet];
    default:
      return [
        overviewSheet,
        categoriesSheet,
        incomeSheet,
        expensesSheet,
        accountsSheet,
        debtsSheet,
        savingsSheet,
        investmentsSheet,
        recoverySheet,
      ];
  }
}

export function buildExcelWorkbookXml(sheets: ReportSheet[]): string {
  const worksheetsXml = sheets
    .map((sheet) => {
      const headerRow = `<Row>${sheet.headers
        .map((h) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
        .join("")}</Row>`;
      const dataRows =
        sheet.rows.length > 0
          ? sheet.rows
              .map(
                (row) =>
                  `<Row>${row
                    .map((cell) =>
                      typeof cell === "number" && Number.isFinite(cell)
                        ? `<Cell><Data ss:Type="Number">${cell}</Data></Cell>`
                        : `<Cell><Data ss:Type="String">${escapeXml(String(cell))}</Data></Cell>`,
                    )
                    .join("")}</Row>`,
              )
              .join("")
          : `<Row><Cell><Data ss:Type="String">No records</Data></Cell></Row>`;
      return `<Worksheet ss:Name="${escapeXml(sanitizeSheetName(sheet.name))}"><Table>${headerRow}${dataRows}</Table></Worksheet>`;
    })
    .join("");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    "<Styles>",
    '<Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/></Style>',
    "</Styles>",
    worksheetsXml,
    "</Workbook>",
  ].join("\n");
}

export function buildTextReport(
  title: string,
  subtitle: string,
  sheets: ReportSheet[],
): string {
  const lines: string[] = [title, subtitle, "=".repeat(Math.max(title.length, 48)), ""];
  for (const sheet of sheets) {
    lines.push(`## ${sheet.name}`);
    lines.push("-".repeat(sheet.name.length + 3));
    if (sheet.rows.length === 0) {
      lines.push("(No records)");
      lines.push("");
      continue;
    }
    const allRows = [sheet.headers, ...sheet.rows.map((r) => r.map((c) => String(c)))];
    const colWidths = sheet.headers.map((_, colIdx) =>
      Math.min(
        34,
        Math.max(...allRows.map((row) => (row[colIdx] ?? "").length)),
      ),
    );
    for (let rIdx = 0; rIdx < allRows.length; rIdx++) {
      const currentRow = allRows[rIdx] ?? [];
      const formatted = currentRow
        .map((cell, cIdx) => {
          const width = colWidths[cIdx] ?? 12;
          return cell.slice(0, width).padEnd(width);
        })
        .join(" | ");
      lines.push(formatted);
      if (rIdx === 0) {
        lines.push(colWidths.map((w) => "-".repeat(w)).join("-+-"));
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll("(", "\\(")
    .replaceAll(")", "\\)");
}

export function buildPdfDocument(
  title: string,
  subtitle: string,
  sheets: ReportSheet[],
): Uint8Array {
  const textReport = buildTextReport(title, subtitle, sheets);
  const rawLines: string[] = [];
  for (const line of textReport.split("\n")) {
    if (line.length <= 92) {
      rawLines.push(line);
    } else {
      for (let i = 0; i < line.length; i += 92) {
        rawLines.push(line.slice(i, i + 92));
      }
    }
  }

  const linesPerPage = 48;
  const pages: string[][] = [];
  for (let i = 0; i < rawLines.length; i += linesPerPage) {
    pages.push(rawLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) {
    pages.push([title]);
  }

  // Build PDF 1.4 objects:
  // 1: Catalog, 2: Pages, 3: Courier Font, then pairs of (Page, Content)
  const objects: string[] = [];
  const pageObjectIds: number[] = [];
  const firstPageId = 4;

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    pageObjectIds.push(firstPageId + pIdx * 2);
  }

  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`,
  );
  objects.push(
    "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n",
  );

  pages.forEach((pageLines, pIdx) => {
    const pageId = firstPageId + pIdx * 2;
    const contentId = pageId + 1;
    const streamCmds = ["BT", "/F1 9 Tf", "40 752 Td", "14 TL"];
    pageLines.forEach((line, idx) => {
      const escaped = pdfEscape(line);
      streamCmds.push(idx === 0 ? `(${escaped}) Tj` : `T* (${escaped}) Tj`);
    });
    streamCmds.push("ET");
    const streamStr = streamCmds.join("\n");

    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream\nendobj\n`,
    );
  });

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLen = 0;

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    byteLen += bytes.length;
  };

  pushStr("%PDF-1.4\n");
  for (const obj of objects) {
    offsets.push(byteLen);
    pushStr(obj);
  }

  const xrefOffset = byteLen;
  pushStr(`xref\n0 ${objects.length + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const output = new Uint8Array(byteLen);
  let pos = 0;
  for (const chunk of chunks) {
    output.set(chunk, pos);
    pos += chunk.length;
  }
  return output;
}

export function triggerDownload(
  filename: string,
  content: string | Uint8Array,
  mimeType: string,
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blobPart: BlobPart =
    typeof content === "string"
      ? content
      : new Uint8Array(content.buffer as ArrayBuffer, content.byteOffset, content.byteLength);
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
