"use client";
/**
 * Purpose: Interactive Cash Flow & Payment Calendar combining recurring monthly bills with rolling-average income projections per income category.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/PaymentCalendarPanel.test.tsx
 * Invariants: Clamps due_day 29-31 to month length; uses UTC day math for weekly/biweekly income cycles; preserves form inputs on error.
 */

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { formatCurrency } from "../lib/format";
import type {
  BudgetCategoryRead,
  GigJobCreate,
  GigJobRead,
  IncomeSourceRead,
  IncomeStreamSummary,
  MonthlyCashFlowSummary,
  PaycheckCreate,
  PaycheckRead,
  PaymentAccountRead,
  PaymentMethod,
  RecurringPaymentCreate,
  RecurringPaymentLogRequest,
  RecurringPaymentRead,
  RecurringPaymentUpdate,
  SuggestionField,
  SuggestionItem,
  TransactionRead,
} from "../types/api";
import { AutocompleteInput } from "./AutocompleteInput";
import { CollapsibleCard } from "./CollapsibleCard";

export interface PaymentCalendarPanelProps {
  currency: string;
  monthYear: string;
  isAuthenticated: boolean;
  payments: RecurringPaymentRead[];
  transactions: TransactionRead[];
  categories: BudgetCategoryRead[];
  accounts: PaymentAccountRead[];
  incomeSources?: IncomeSourceRead[];
  cashFlow?: MonthlyCashFlowSummary | null;
  paychecks?: PaycheckRead[];
  gigJobs?: GigJobRead[];
  focusedDay?: number | null;
  onCreatePayment: (payload: RecurringPaymentCreate) => Promise<boolean>;
  onUpdatePayment: (paymentId: string, payload: RecurringPaymentUpdate) => Promise<boolean>;
  onDeletePayment: (paymentId: string) => Promise<boolean>;
  onLogPaid: (paymentId: string, payload: RecurringPaymentLogRequest) => Promise<boolean>;
  onRecordPaycheck?: (payload: PaycheckCreate) => Promise<boolean>;
  onRecordGigJob?: (payload: GigJobCreate) => Promise<boolean>;
  onFetchSuggestions?: (field: SuggestionField, query: string) => Promise<SuggestionItem[]>;
}

type CalendarFilterMode = "all" | "income" | "bills";
type IncomeScheduleCadence = "auto" | "monthly" | "semi_monthly" | "biweekly" | "weekly";

interface IncomeScheduleOverride {
  cadence: IncomeScheduleCadence;
  anchorDay: number;
}

export interface CalendarIncomeEvent {
  id: string;
  sourceId: string;
  sourceName: string;
  payStructure: string;
  day: number;
  dateIso: string;
  amount: number;
  status: "received" | "projected";
  isGig: boolean;
  label?: string;
}

const INCOME_SCHEDULE_STORAGE_KEY = "money_plan_calendar_income_schedules_v1";

const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: "debit", label: "Debit" },
  { value: "e_transfer", label: "Interac e-Transfer" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "credit_card", label: "Credit Card" },
  { value: "prepaid_credit_card", label: "Prepaid Credit Card" },
  { value: "cash", label: "Cash" },
  { value: "prepaid", label: "Prepaid Card" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function parseMonthInfo(monthYear: string): {
  year: number;
  month: number;
  daysInMonth: number;
  firstWeekday: number;
} {
  const [yStr, mStr] = monthYear.split("-");
  let year = Number(yStr);
  let month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth() + 1;
  }
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  return { year, month, daysInMonth, firstWeekday };
}

function formatDueDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function utcDayNumber(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function parseIsoDateParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

function readScheduleOverrides(): Record<string, IncomeScheduleOverride> {
  try {
    if (typeof window === "undefined" || !window.localStorage) return {};
    const raw = window.localStorage.getItem(INCOME_SCHEDULE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, IncomeScheduleOverride>)
      : {};
  } catch {
    return {};
  }
}

function writeScheduleOverrides(map: Record<string, IncomeScheduleOverride>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(INCOME_SCHEDULE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

function daysMatchingInterval(
  year: number,
  month: number,
  daysInMonth: number,
  anchorUtcDay: number,
  intervalDays: number,
): number[] {
  const out: number[] = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const diff = utcDayNumber(year, month, d) - anchorUtcDay;
    if (((diff % intervalDays) + intervalDays) % intervalDays === 0) {
      out.push(d);
    }
  }
  return out;
}

function fridaysInMonth(year: number, month: number, daysInMonth: number): number[] {
  const out: number[] = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    if (new Date(Date.UTC(year, month - 1, d)).getUTCDay() === 5) {
      out.push(d);
    }
  }
  return out;
}

function buildEffectiveStreams(
  cashFlow: MonthlyCashFlowSummary | null | undefined,
  incomeSources: IncomeSourceRead[],
): IncomeStreamSummary[] {
  if (cashFlow && cashFlow.streams.length > 0) {
    return cashFlow.streams.filter((s) => s.pay_structure !== "gig_bit_work");
  }
  return incomeSources
    .filter((s) => s.is_active && s.pay_structure !== "gig_bit_work")
    .map((s) => {
      const fixed = s.fixed_monthly_amount ?? "0.00";
      return {
        source_id: s.id,
        name: s.name,
        pay_structure: s.pay_structure,
        projection_mode: s.projection_mode,
        normalized_monthly_net: fixed,
        average_net_paycheck: s.pay_structure === "fixed_monthly" ? fixed : null,
        rolling_average_monthly: fixed,
        rolling_average_per_deposit: s.pay_structure === "fixed_monthly" ? fixed : null,
        last_pay_date: null,
        effective_hourly_rate: null,
        actual_month_total: "0.00",
      };
    });
}

function streamRollingMonthly(stream: IncomeStreamSummary): number {
  const raw =
    stream.rolling_average_monthly !== undefined
      ? Number(stream.rolling_average_monthly)
      : Number(stream.normalized_monthly_net);
  if (Number.isFinite(raw) && raw > 0) return raw;
  const fallback = Number(stream.normalized_monthly_net);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

export function PaymentCalendarPanel({
  currency,
  monthYear,
  isAuthenticated,
  payments,
  transactions,
  categories,
  accounts,
  incomeSources = [],
  cashFlow = null,
  paychecks = [],
  gigJobs: _gigJobs = [],
  focusedDay = null,
  onCreatePayment,
  onUpdatePayment,
  onDeletePayment,
  onLogPaid,
  onRecordPaycheck,
  onRecordGigJob,
  onFetchSuggestions,
}: PaymentCalendarPanelProps) {
  const { year, month, daysInMonth, firstWeekday } = useMemo(
    () => parseMonthInfo(monthYear),
    [monthYear],
  );

  // Add form state
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDay, setDueDay] = useState("1");
  const [categoryName, setCategoryName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("debit");
  const [paymentAccountId, setPaymentAccountId] = useState("");
  const [autopay, setAutopay] = useState(false);
  const [notes, setNotes] = useState("");

  // Calendar display controls
  const [selectedDay, setSelectedDay] = useState<number | null>(focusedDay);
  const [filterMode, setFilterMode] = useState<CalendarFilterMode>("all");

  useEffect(() => {
    if (focusedDay !== null) {
      setSelectedDay(focusedDay);
    }
  }, [focusedDay, monthYear]);
  const [scheduleOverrides, setScheduleOverrides] = useState<
    Record<string, IncomeScheduleOverride>
  >(() => readScheduleOverrides());

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    amount: string;
    due_day: string;
    category_name: string;
    payment_method: PaymentMethod;
    payment_account_id: string;
    autopay: boolean;
    is_active: boolean;
    notes: string;
  } | null>(null);

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.is_archived),
    [categories],
  );

  const paidPaymentIds = useMemo(() => {
    const paid = new Set<string>();
    for (const p of payments) {
      const prefix = `recurring_id:${p.id}`;
      if (transactions.some((tx) => tx.notes.startsWith(prefix))) {
        paid.add(p.id);
      }
    }
    return paid;
  }, [payments, transactions]);

  const activePayments = useMemo(() => payments.filter((p) => p.is_active), [payments]);

  const paymentsByDay = useMemo(() => {
    const map = new Map<number, RecurringPaymentRead[]>();
    for (const p of activePayments) {
      const clamped = Math.min(Math.max(1, p.due_day), daysInMonth);
      const list = map.get(clamped) ?? [];
      list.push(p);
      map.set(clamped, list);
    }
    return map;
  }, [activePayments, daysInMonth]);

  // Build effective income streams (income categories) and calendar income events
  const effectiveStreams = useMemo(
    () => buildEffectiveStreams(cashFlow, incomeSources),
    [cashFlow, incomeSources],
  );

  const sourceNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const src of incomeSources) map.set(src.id, src.name);
    for (const st of effectiveStreams) map.set(st.source_id, st.name);
    return map;
  }, [incomeSources, effectiveStreams]);

  const gigSourceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const src of incomeSources) {
      if (src.pay_structure === "gig_bit_work") ids.add(src.id);
    }
    for (const st of cashFlow?.streams ?? []) {
      if (st.pay_structure === "gig_bit_work") ids.add(st.source_id);
    }
    return ids;
  }, [incomeSources, cashFlow]);

  const incomeEvents = useMemo<CalendarIncomeEvent[]>(() => {
    const events: CalendarIncomeEvent[] = [];
    const monthPrefix = `${monthYear}-`;

    // 1. Actual received paychecks in this month (gig work excluded from calendar)
    const receivedBySource = new Map<string, number[]>();
    for (const pc of paychecks) {
      if (!pc.pay_date.startsWith(monthPrefix)) continue;
      if (gigSourceIds.has(pc.income_source_id)) continue;
      const parts = parseIsoDateParts(pc.pay_date);
      if (!parts) continue;
      const amt = Number(pc.net_amount) || 0;
      events.push({
        id: `pc-${pc.id}`,
        sourceId: pc.income_source_id,
        sourceName: sourceNameMap.get(pc.income_source_id) ?? "Paycheck",
        payStructure: "paycheck",
        day: parts.day,
        dateIso: pc.pay_date,
        amount: amt,
        status: "received",
        isGig: false,
      });
      const list = receivedBySource.get(pc.income_source_id) ?? [];
      list.push(parts.day);
      receivedBySource.set(pc.income_source_id, list);
    }

    // 2. Projected rolling-average paydays per active non-gig income category
    for (const stream of effectiveStreams) {
      const rollingMonthly = streamRollingMonthly(stream);
      if (rollingMonthly <= 0) continue;

      const perDepositRaw =
        stream.rolling_average_per_deposit != null
          ? Number(stream.rolling_average_per_deposit)
          : stream.average_net_paycheck != null
            ? Number(stream.average_net_paycheck)
            : null;
      const perDeposit =
        perDepositRaw !== null && Number.isFinite(perDepositRaw) && perDepositRaw > 0
          ? perDepositRaw
          : null;

      const override = scheduleOverrides[stream.source_id];
      const cadence: IncomeScheduleCadence = override?.cadence ?? "auto";
      const lastPayParts = stream.last_pay_date ? parseIsoDateParts(stream.last_pay_date) : null;

      let scheduledDays: number[] = [];
      let depositAmount = rollingMonthly;

      if (cadence === "monthly") {
        const d = Math.min(Math.max(1, override?.anchorDay ?? 1), daysInMonth);
        scheduledDays = [d];
        depositAmount = rollingMonthly;
      } else if (cadence === "semi_monthly") {
        const d1 = Math.min(Math.max(1, override?.anchorDay ?? 1), daysInMonth);
        const d2Raw = d1 <= 15 ? d1 + 14 : Math.max(1, d1 - 14);
        const d2 = Math.min(Math.max(1, d2Raw), daysInMonth);
        scheduledDays = d1 === d2 ? [d1] : [Math.min(d1, d2), Math.max(d1, d2)];
        depositAmount = rollingMonthly / scheduledDays.length;
      } else if (cadence === "biweekly") {
        const anchorDay = Math.min(Math.max(1, override?.anchorDay ?? 1), daysInMonth);
        scheduledDays = daysMatchingInterval(
          year,
          month,
          daysInMonth,
          utcDayNumber(year, month, anchorDay),
          14,
        );
        depositAmount = perDeposit ?? rollingMonthly / (26 / 12);
      } else if (cadence === "weekly") {
        const anchorDay = Math.min(Math.max(1, override?.anchorDay ?? 1), daysInMonth);
        scheduledDays = daysMatchingInterval(
          year,
          month,
          daysInMonth,
          utcDayNumber(year, month, anchorDay),
          7,
        );
        depositAmount = perDeposit ?? rollingMonthly / (52 / 12);
      } else {
        // Automatic schedule derived from pay_structure + last_pay_date
        if (stream.pay_structure === "fixed_monthly") {
          const anchorDom = lastPayParts ? lastPayParts.day : 1;
          scheduledDays = [Math.min(Math.max(1, anchorDom), daysInMonth)];
          depositAmount = rollingMonthly;
        } else if (stream.pay_structure === "weekly_variable") {
          if (lastPayParts) {
            scheduledDays = daysMatchingInterval(
              year,
              month,
              daysInMonth,
              utcDayNumber(lastPayParts.year, lastPayParts.month, lastPayParts.day),
              7,
            );
          } else {
            scheduledDays = fridaysInMonth(year, month, daysInMonth);
          }
          depositAmount = perDeposit ?? rollingMonthly / (52 / 12);
        } else if (
          stream.pay_structure === "biweekly_variable" ||
          stream.pay_structure === "hourly_variable"
        ) {
          if (lastPayParts) {
            scheduledDays = daysMatchingInterval(
              year,
              month,
              daysInMonth,
              utcDayNumber(lastPayParts.year, lastPayParts.month, lastPayParts.day),
              14,
            );
          } else {
            scheduledDays = [1, Math.min(15, daysInMonth)];
          }
          depositAmount = perDeposit ?? rollingMonthly / (26 / 12);
        } else {
          // gig_bit_work: distribute rolling monthly average across weekly Fridays (or anchor cadence)
          scheduledDays = lastPayParts
            ? daysMatchingInterval(
                year,
                month,
                daysInMonth,
                utcDayNumber(lastPayParts.year, lastPayParts.month, lastPayParts.day),
                7,
              )
            : fridaysInMonth(year, month, daysInMonth);
          depositAmount =
            scheduledDays.length > 0 ? rollingMonthly / scheduledDays.length : rollingMonthly;
        }
      }

      const matchedReceivedIndices = new Set<number>();
      const sourceReceivedDays = receivedBySource.get(stream.source_id) ?? [];

      for (const day of scheduledDays) {
        const matchIdx = sourceReceivedDays.findIndex(
          (rDay, idx) => !matchedReceivedIndices.has(idx) && Math.abs(rDay - day) <= 2,
        );
        if (matchIdx >= 0) {
          matchedReceivedIndices.add(matchIdx);
          continue;
        }
        const dateIso = formatDueDate(year, month, day);
        events.push({
          id: `proj-${stream.source_id}-${dateIso}`,
          sourceId: stream.source_id,
          sourceName: stream.name,
          payStructure: stream.pay_structure,
          day,
          dateIso,
          amount: Math.round(depositAmount * 100) / 100,
          status: "projected",
          isGig: stream.pay_structure === "gig_bit_work",
        });
      }
    }

    return events.sort((a, b) => a.day - b.day || a.sourceName.localeCompare(b.sourceName));
  }, [
    effectiveStreams,
    paychecks,
    gigSourceIds,
    monthYear,
    year,
    month,
    daysInMonth,
    scheduleOverrides,
    sourceNameMap,
  ]);

  const incomeEventsByDay = useMemo(() => {
    const map = new Map<number, CalendarIncomeEvent[]>();
    for (const ev of incomeEvents) {
      const list = map.get(ev.day) ?? [];
      list.push(ev);
      map.set(ev.day, list);
    }
    return map;
  }, [incomeEvents]);

  // Paycheck set-aside windows: how much to put aside from each paycheck until the next paycheck
  const paycheckSetAsideWindows = useMemo(() => {
    const uniquePaydays = Array.from(incomeEventsByDay.keys()).sort((a, b) => a - b);
    if (uniquePaydays.length === 0) return [];
    const firstPayday = uniquePaydays[0]!;
    const nextMonthNum = month === 12 ? 1 : month + 1;
    const nextYearNum = month === 12 ? year + 1 : year;
    const nextMonthDays = new Date(nextYearNum, nextMonthNum, 0).getDate();

    return uniquePaydays.map((day, idx) => {
      const events = incomeEventsByDay.get(day) ?? [];
      const paycheckTotal = events.reduce((sum, ev) => sum + ev.amount, 0);
      const nextPaydayInMonth = uniquePaydays[idx + 1];
      const coveredBills: Array<{
        payment: RecurringPaymentRead;
        dueDay: number;
        isNextMonth: boolean;
      }> = [];

      if (nextPaydayInMonth !== undefined) {
        for (let d = day; d < nextPaydayInMonth; d += 1) {
          for (const bill of paymentsByDay.get(d) ?? []) {
            coveredBills.push({ payment: bill, dueDay: d, isNextMonth: false });
          }
        }
      } else {
        // Last paycheck of the month covers through month-end plus early bills before next month's first payday
        for (let d = day; d <= daysInMonth; d += 1) {
          for (const bill of paymentsByDay.get(d) ?? []) {
            coveredBills.push({ payment: bill, dueDay: d, isNextMonth: false });
          }
        }
        const wrapEnd = Math.min(firstPayday, nextMonthDays + 1);
        for (const bill of activePayments) {
          const clampedNext = Math.min(Math.max(1, bill.due_day), nextMonthDays);
          if (clampedNext < wrapEnd) {
            coveredBills.push({ payment: bill, dueDay: clampedNext, isNextMonth: true });
          }
        }
      }

      const setAsideAmount = coveredBills.reduce(
        (sum, item) => sum + (Number(item.payment.amount) || 0),
        0,
      );
      const windowEndLabel =
        nextPaydayInMonth !== undefined
          ? formatDueDate(year, month, Math.max(day, nextPaydayInMonth - 1))
          : `${formatDueDate(nextYearNum, nextMonthNum, Math.max(1, firstPayday - 1))} (next mo)`;

      return {
        day,
        dateIso: formatDueDate(year, month, day),
        windowEndLabel,
        sources: Array.from(new Set(events.map((e) => e.sourceName))),
        paycheckTotal,
        coveredBills,
        setAsideAmount,
        remainingAfterBills: paycheckTotal - setAsideAmount,
      };
    });
  }, [incomeEventsByDay, paymentsByDay, activePayments, year, month, daysInMonth]);

  const setAsideByPayday = useMemo(() => {
    const map = new Map<number, number>();
    for (const w of paycheckSetAsideWindows) {
      map.set(w.day, w.setAsideAmount);
    }
    return map;
  }, [paycheckSetAsideWindows]);

  function updateStreamSchedule(
    sourceId: string,
    cadence: IncomeScheduleCadence,
    anchorDay: number,
  ): void {
    const next = { ...scheduleOverrides };
    if (cadence === "auto") {
      delete next[sourceId];
    } else {
      next[sourceId] = { cadence, anchorDay: Math.min(Math.max(1, anchorDay), 31) };
    }
    setScheduleOverrides(next);
    writeScheduleOverrides(next);
  }

  async function handleLogProjectedIncome(ev: CalendarIncomeEvent): Promise<void> {
    const matchedSource = incomeSources.find((s) => s.id === ev.sourceId);
    const defaultAccountId = matchedSource?.payment_account_id ?? null;
    if (ev.isGig && onRecordGigJob) {
      await onRecordGigJob({
        income_source_id: ev.sourceId,
        ...(defaultAccountId ? { payment_account_id: defaultAccountId } : {}),
        job_date: ev.dateIso,
        label: `${ev.sourceName} (Rolling Avg)`,
        net_amount: ev.amount.toFixed(2),
        currency,
      });
      return;
    }
    if (onRecordPaycheck) {
      await onRecordPaycheck({
        income_source_id: ev.sourceId,
        ...(defaultAccountId ? { payment_account_id: defaultAccountId } : {}),
        pay_date: ev.dateIso,
        net_amount: ev.amount.toFixed(2),
      });
    }
  }

  const totalRollingMonthlyIncome = effectiveStreams.reduce(
    (sum, s) => sum + streamRollingMonthly(s),
    0,
  );
  const receivedIncomeTotal = incomeEvents
    .filter((ev) => ev.status === "received")
    .reduce((sum, ev) => sum + ev.amount, 0);

  const totalMonthlyRecurring = activePayments.reduce((sum, p) => sum + Number(p.amount), 0);
  const paidMonthlyTotal = activePayments
    .filter((p) => paidPaymentIds.has(p.id))
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const remainingDueTotal = Math.max(0, totalMonthlyRecurring - paidMonthlyTotal);
  const paidCount = activePayments.filter((p) => paidPaymentIds.has(p.id)).length;
  const autopayCount = activePayments.filter((p) => p.autopay).length;
  const projectedNetCashFlow = totalRollingMonthlyIncome - totalMonthlyRecurring;

  const calendarCells = useMemo(() => {
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push(null);
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push(d);
    }
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }
    return cells;
  }, [firstWeekday, daysInMonth]);

  async function handleAdd(e: FormEvent): Promise<void> {
    e.preventDefault();
    const dayNum = Number(dueDay);
    if (!name.trim() || !amount || !Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) return;
    const ok = await onCreatePayment({
      name: name.trim(),
      amount,
      due_day: dayNum,
      category_name: categoryName,
      payment_method: paymentMethod,
      payment_account_id: paymentAccountId || null,
      autopay,
      is_active: true,
      notes: notes.trim(),
    });
    if (ok) {
      setName("");
      setAmount("");
      setNotes("");
      setAutopay(false);
    }
  }

  const visibleListPayments =
    selectedDay === null
      ? payments
      : payments.filter(
          (p) => p.is_active && Math.min(Math.max(1, p.due_day), daysInMonth) === selectedDay,
        );

  const visibleIncomeEvents =
    selectedDay === null ? incomeEvents : incomeEvents.filter((ev) => ev.day === selectedDay);

  const showIncomeOnGrid = filterMode === "all" || filterMode === "income";
  const showBillsOnGrid = filterMode === "all" || filterMode === "bills";

  return (
    <div data-component="payment-calendar-panel" className="space-y-6">
      {/* KPI Summary */}
      <CollapsibleCard
        cardId="calendar-kpi-summary"
        title={`Monthly Cash Flow Summary (${monthYear})`}
        bodyClassName="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div>
          <p className="text-xs text-slate-500">Projected Income (Rolling Avg)</p>
          <p
            data-testid="calendar-projected-income"
            className="mt-1 font-mono text-lg font-bold text-emerald-700"
          >
            {formatCurrency(totalRollingMonthlyIncome.toFixed(2), currency)}
          </p>
          <p className="text-[11px] text-slate-500">
            ~{formatCurrency((totalRollingMonthlyIncome / daysInMonth).toFixed(2), currency)}/day ·
            Received: {formatCurrency(receivedIncomeTotal.toFixed(2), currency)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Monthly Recurring Bills</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900">
            {formatCurrency(totalMonthlyRecurring.toFixed(2), currency)}
          </p>
          <p className="text-[11px] text-slate-500">
            Paid: {formatCurrency(paidMonthlyTotal.toFixed(2), currency)} ({paidCount}/
            {activePayments.length})
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Projected Net (Income − Bills)</p>
          <p
            className={`mt-1 font-mono text-lg font-bold ${
              projectedNetCashFlow >= 0 ? "text-teal-700" : "text-rose-700"
            }`}
          >
            {projectedNetCashFlow >= 0 ? "+" : ""}
            {formatCurrency(projectedNetCashFlow.toFixed(2), currency)}
          </p>
          <p className="text-[11px] text-slate-500">
            {effectiveStreams.length} income {effectiveStreams.length === 1 ? "category" : "categories"}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Bills Remaining Due ({monthYear})</p>
          <p className="mt-1 font-mono text-lg font-bold text-amber-700">
            {formatCurrency(remainingDueTotal.toFixed(2), currency)}
          </p>
          <p className="text-[11px] text-slate-500">
            Auto-Pay: {autopayCount}/{activePayments.length}
          </p>
        </div>
      </CollapsibleCard>

      {/* Monthly Calendar Grid */}
      <CollapsibleCard
        cardId="calendar-monthly-grid"
        title={`Cash Flow Calendar — ${monthYear}`}
        dataHelpTitle="Monthly Cash Flow & Payment Calendar"
        dataHelp="Shows both rolling-average projected/received income by income category (green) and recurring monthly bills (amber/indigo/green) for the active month. Click any day to filter both lists below."
        bodyClassName="space-y-3"
        headerActions={
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "income", label: "Income Only" },
                { id: "bills", label: "Bills Only" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  filterMode === opt.id
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
            {selectedDay !== null && (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Show All Days (Day {selectedDay})
              </button>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Income (Rolling Avg / Received)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-indigo-500" />
            Auto-Pay Bill
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Bill Due
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase text-slate-500">
          {WEEKDAYS.map((wd) => (
            <div key={wd} className="py-1">
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {calendarCells.map((day, idx) => {
            if (day === null) {
              return (
                <div
                  key={`empty-${idx}`}
                  className="min-h-[84px] rounded-lg border border-transparent bg-slate-50/40"
                />
              );
            }
            const dayBills = showBillsOnGrid ? (paymentsByDay.get(day) ?? []) : [];
            const dayIncomes = showIncomeOnGrid ? (incomeEventsByDay.get(day) ?? []) : [];
            const dayIncomeSum = dayIncomes.reduce((acc, ev) => acc + ev.amount, 0);
            const dayBillSum = dayBills.reduce((acc, p) => acc + Number(p.amount), 0);
            const isSelected = selectedDay === day;
            const hasActivity = dayBills.length > 0 || dayIncomes.length > 0;

            return (
              <div
                key={`day-${day}`}
                onClick={() => setSelectedDay(isSelected ? null : day)}
                className={`min-h-[84px] cursor-pointer rounded-lg border p-1.5 transition ${
                  isSelected
                    ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                    : dayIncomes.length > 0 && dayBills.length === 0
                      ? "border-emerald-200 bg-emerald-50/20 hover:border-emerald-400"
                      : hasActivity
                        ? "border-indigo-200 bg-indigo-50/20 hover:border-indigo-400"
                        : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-0.5 text-[11px]">
                  <span className="font-semibold text-slate-700">{day}</span>
                  <div className="flex items-center gap-1 font-mono text-[10px]">
                    {dayIncomeSum > 0 && (
                      <span className="font-semibold text-emerald-700">
                        +{formatCurrency(dayIncomeSum.toFixed(0), currency)}
                      </span>
                    )}
                    {dayBillSum > 0 && (
                      <span className="text-rose-700">
                        -{formatCurrency(dayBillSum.toFixed(0), currency)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-1 space-y-1">
                  {dayIncomes.map((ev) => (
                    <div
                      key={ev.id}
                      data-testid={`calendar-income-pill-${ev.id}`}
                      title={`${ev.sourceName} — +${formatCurrency(ev.amount.toFixed(2), currency)} (${ev.status === "received" ? "Received" : "Rolling Avg Projected"})`}
                      className={`truncate rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        ev.status === "received"
                          ? "bg-emerald-600 text-white"
                          : "border border-dashed border-emerald-400 bg-emerald-50 text-emerald-800"
                      }`}
                    >
                      {ev.status === "received" ? "✓ " : "+"}
                      {ev.sourceName}
                    </div>
                  ))}
                  {dayIncomes.length > 0 && setAsideByPayday.has(day) && (
                    <div
                      data-testid={`calendar-set-aside-day-${day}`}
                      title={`Put aside ${formatCurrency((setAsideByPayday.get(day) ?? 0).toFixed(2), currency)} for bills until next paycheck`}
                      className="truncate rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-900"
                    >
                      Hold {formatCurrency((setAsideByPayday.get(day) ?? 0).toFixed(0), currency)}
                    </div>
                  )}
                  {dayBills.map((item) => {
                    const isPaid = paidPaymentIds.has(item.id);
                    return (
                      <div
                        key={item.id}
                        data-testid={`calendar-bill-pill-${item.id}`}
                        title={`${item.name} — -${formatCurrency(item.amount, currency)}${isPaid ? " (Paid)" : ""}`}
                        className={`truncate rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          isPaid
                            ? "bg-teal-100 text-teal-800"
                            : item.autopay
                              ? "bg-indigo-100 text-indigo-800"
                              : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {isPaid ? "✓ " : ""}
                        {item.name}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </CollapsibleCard>

      {/* Paycheck Set-Aside Breakdown */}
      <CollapsibleCard
        cardId="calendar-paycheck-set-aside"
        className="sm:p-6"
        bodyClassName="space-y-3"
        title={`Paycheck Set-Aside Plan (${monthYear})`}
        subtitle="Exact amount to set aside from each paycheck to cover scheduled bills until the following paycheck."
        dataHelpTitle="Paycheck Set-Aside Plan"
        dataHelp="Calculates every recurring payment due between each paycheck and the next paycheck (wrapping into early next month after your final paycheck of the month) so you know exactly how much to set aside on payday."
      >
        {paycheckSetAsideWindows.length === 0 ? (
          <p className="text-sm text-slate-500">
            Add an active income source or paycheck to calculate per-paycheck bill set-aside amounts.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {paycheckSetAsideWindows.map((win) => {
              const isShort = win.remainingAfterBills < 0;
              return (
                <article
                  key={win.dateIso}
                  data-testid={`paycheck-set-aside-${win.day}`}
                  className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        Payday {win.dateIso} · {win.sources.join(", ")}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Covers bills through {win.windowEndLabel}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-emerald-700">
                      +{formatCurrency(win.paycheckTotal.toFixed(2), currency)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-white p-2.5">
                    <div>
                      <p className="text-[11px] text-slate-500">Set Aside for Bills</p>
                      <p className="font-mono text-sm font-bold text-sky-800">
                        {formatCurrency(win.setAsideAmount.toFixed(2), currency)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">
                        {isShort ? "Shortfall" : "Left After Bills"}
                      </p>
                      <p
                        className={`font-mono text-sm font-bold ${
                          isShort ? "text-red-700" : "text-emerald-700"
                        }`}
                      >
                        {isShort ? "-" : "+"}
                        {formatCurrency(Math.abs(win.remainingAfterBills).toFixed(2), currency)}
                      </p>
                    </div>
                  </div>

                  {win.coveredBills.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No scheduled bills due before the next paycheck.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-200/70">
                      {win.coveredBills.map((item, idx) => (
                        <li
                          key={`${item.payment.id}-${idx}`}
                          className="flex items-center justify-between py-1"
                        >
                          <span className="text-slate-700">
                            {item.payment.name}{" "}
                            <span className="text-slate-400">
                              (day {item.dueDay}
                              {item.isNextMonth ? " next mo" : ""})
                            </span>
                          </span>
                          <span className="font-mono font-medium text-slate-900">
                            {formatCurrency(item.payment.amount, currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </CollapsibleCard>

      {/* Rolling-Average Income by Category */}
      <CollapsibleCard
        cardId="calendar-rolling-income"
        className="sm:p-6"
        bodyClassName="space-y-4"
        title={`Income on Calendar — Rolling Average (${visibleIncomeEvents.length} events)`}
        subtitle="Based on your active income categories and rolling lookback average."
        dataHelpTitle="Rolling-Average Income Schedule"
        dataHelp="Automatically calculates projected deposits for each active Income category using its rolling average. Adjust any category's payday cadence or log a projected payday directly into your Income ledger."
      >

        {/* Income Category Rolling-Average Summary & Cadence Controls */}
        {effectiveStreams.length === 0 ? (
          <p className="text-sm text-slate-500">
            No active income categories yet. Add an income source and paychecks/gigs in the Income
            tab to project rolling-average income on this calendar.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {effectiveStreams.map((stream) => {
              const rollingMo = streamRollingMonthly(stream);
              const perDep =
                stream.rolling_average_per_deposit != null
                  ? Number(stream.rolling_average_per_deposit)
                  : stream.average_net_paycheck != null
                    ? Number(stream.average_net_paycheck)
                    : null;
              const override = scheduleOverrides[stream.source_id];
              const currentCadence: IncomeScheduleCadence = override?.cadence ?? "auto";
              const currentAnchor = override?.anchorDay ?? 1;

              return (
                <div
                  key={stream.source_id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 border-l-4 border-l-emerald-500 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{stream.name}</p>
                      <p className="text-[11px] capitalize text-slate-500">
                        {stream.pay_structure.replaceAll("_", " ")}
                        {stream.last_pay_date ? ` · Last paid ${stream.last_pay_date}` : ""}
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="font-bold text-emerald-700">
                        +{formatCurrency(rollingMo.toFixed(2), currency)}/mo
                      </p>
                      <p
                        data-testid={`income-daily-${stream.source_id}`}
                        className="text-[11px] font-medium text-emerald-700"
                      >
                        ~{formatCurrency((rollingMo / daysInMonth).toFixed(2), currency)}/day
                      </p>
                      {perDep !== null && perDep > 0 && (
                        <p className="text-[11px] text-slate-500">
                          ~{formatCurrency(perDep.toFixed(2), currency)}/deposit
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2">
                    <label className="flex items-center gap-1 text-[11px] text-slate-600">
                      <span>Schedule</span>
                      <select
                        aria-label={`Calendar schedule for ${stream.name}`}
                        value={currentCadence}
                        onChange={(e) =>
                          updateStreamSchedule(
                            stream.source_id,
                            e.target.value as IncomeScheduleCadence,
                            currentAnchor,
                          )
                        }
                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-800"
                      >
                        <option value="auto">Auto (from pay history)</option>
                        <option value="monthly">Monthly</option>
                        <option value="semi_monthly">Twice a Month</option>
                        <option value="biweekly">Biweekly (14d)</option>
                        <option value="weekly">Weekly (7d)</option>
                      </select>
                    </label>
                    {currentCadence !== "auto" && (
                      <label className="flex items-center gap-1 text-[11px] text-slate-600">
                        <span>Anchor Day</span>
                        <input
                          aria-label={`Anchor day for ${stream.name}`}
                          type="number"
                          min="1"
                          max="31"
                          value={currentAnchor}
                          onChange={(e) =>
                            updateStreamSchedule(
                              stream.source_id,
                              currentCadence,
                              Number(e.target.value) || 1,
                            )
                          }
                          className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                        />
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Itemized Income Events for the Month */}
        {visibleIncomeEvents.length > 0 && (
          <ul className="divide-y divide-slate-100 text-sm">
            {visibleIncomeEvents.map((ev) => (
              <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs text-slate-500">{ev.dateIso}</span>
                  <span className="font-medium text-slate-900">{ev.sourceName}</span>
                  {ev.label && ev.label !== ev.sourceName && (
                    <span className="text-xs text-slate-500">({ev.label})</span>
                  )}
                  {ev.status === "received" ? (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      Received ✓
                    </span>
                  ) : (
                    <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                      Rolling Avg Est.
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-emerald-700">
                    +{formatCurrency(ev.amount.toFixed(2), currency)}
                  </span>
                  {ev.status === "projected" && (onRecordPaycheck || onRecordGigJob) && (
                    <button
                      type="button"
                      data-testid={`log-income-${ev.sourceId}-${ev.dateIso}`}
                      disabled={!isAuthenticated}
                      onClick={() => void handleLogProjectedIncome(ev)}
                      className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      Log Income
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleCard>

      {/* Add Recurring Monthly Payment Form */}
      <CollapsibleCard
        cardId="calendar-add-recurring"
        title="Add Recurring Monthly Payment"
        dataHelpTitle="Add Recurring Monthly Payment"
        dataHelp="Schedule any recurring monthly bill (rent, utilities, phone, insurance, subscriptions). Due days 29–31 automatically adjust to the last day of shorter months."
      >
        <form onSubmit={(e) => void handleAdd(e)} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <AutocompleteInput
            aria-label="Recurring Payment Name"
            required
            placeholder="Bill name (e.g., Rent, Hydro) *"
            value={name}
            onChange={setName}
            onFetchSuggestions={
              onFetchSuggestions ? (q) => onFetchSuggestions("recurring_name", q) : undefined
            }
            localSuggestions={[
              ...payments.map((p) => p.name),
              ...transactions.map((t) => t.merchant),
            ]}
            onSelectSuggestion={(item) => {
              if (item.hint) {
                const matched = activeCategories.find(
                  (c) => c.name.trim().toLowerCase() === item.hint!.trim().toLowerCase(),
                );
                if (matched) setCategoryName(matched.name);
              }
            }}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            aria-label="Recurring Payment Amount"
            type="number"
            step="any"
            min="0.01"
            required
            placeholder="Amount ($) *"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            aria-label="Recurring Due Day"
            type="number"
            min="1"
            max="31"
            step="1"
            required
            placeholder="Due Day (1–31) *"
            value={dueDay}
            onChange={(e) => setDueDay(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            aria-label="Recurring Payment Category"
            value={categoryName}
            onChange={(e) => setCategoryName(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Category (optional)</option>
            {activeCategories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <select
            aria-label="Recurring Payment Method"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {PAYMENT_METHODS.map((pm) => (
              <option key={pm.value} value={pm.value}>
                Method: {pm.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Recurring Payment Account"
            value={paymentAccountId}
            onChange={(e) => setPaymentAccountId(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">Account / Card (optional)</option>
            {accounts
              .filter((a) => a.is_active)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.last_four ? ` (•••• ${a.last_four})` : ""}
                </option>
              ))}
          </select>
          <AutocompleteInput
            aria-label="Recurring Payment Notes"
            placeholder="Notes (optional)"
            value={notes}
            onChange={setNotes}
            onFetchSuggestions={
              onFetchSuggestions ? (q) => onFetchSuggestions("recurring_notes", q) : undefined
            }
            localSuggestions={payments.map((p) => p.notes)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={autopay}
              onChange={(e) => setAutopay(e.target.checked)}
            />
            Automatic withdrawal / Auto-Pay
          </label>
          <button
            type="submit"
            disabled={!isAuthenticated}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Add Recurring Payment
          </button>
        </div>
      </form>
      </CollapsibleCard>

      {/* Recurring Payments Schedule List */}
      <CollapsibleCard
        cardId="calendar-scheduled-payments"
        className="sm:p-6"
        bodyClassName="space-y-3"
        title={`Scheduled Monthly Payments for ${monthYear} (${visibleListPayments.length})`}
      >

        {visibleListPayments.length === 0 ? (
          <p className="text-sm text-slate-500">
            {isAuthenticated
              ? selectedDay !== null
                ? `No recurring payments due on day ${selectedDay}.`
                : "No recurring monthly payments added yet. Add your rent, utilities, or bills above."
              : "Sign in to create and manage your recurring payment calendar."}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {visibleListPayments.map((p) => {
              const clampedDay = Math.min(Math.max(1, p.due_day), daysInMonth);
              const dueIso = formatDueDate(year, month, clampedDay);
              const isPaid = paidPaymentIds.has(p.id);
              const linkedAcc = p.payment_account_id
                ? accounts.find((a) => a.id === p.payment_account_id)
                : null;
              const isEditing = editingId === p.id && editDraft !== null;

              if (isEditing) {
                return (
                  <li key={p.id} className="my-1 space-y-2 rounded-lg bg-slate-50 p-3 text-xs">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <input
                        aria-label={`Edit name for ${p.name}`}
                        type="text"
                        value={editDraft.name}
                        onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        aria-label={`Edit amount for ${p.name}`}
                        type="number"
                        step="any"
                        min="0.01"
                        value={editDraft.amount}
                        onChange={(e) => setEditDraft({ ...editDraft, amount: e.target.value })}
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        aria-label={`Edit due day for ${p.name}`}
                        type="number"
                        min="1"
                        max="31"
                        step="1"
                        value={editDraft.due_day}
                        onChange={(e) => setEditDraft({ ...editDraft, due_day: e.target.value })}
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <select
                        aria-label={`Edit category for ${p.name}`}
                        value={editDraft.category_name}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, category_name: e.target.value })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      >
                        <option value="">Uncategorized</option>
                        {activeCategories.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        aria-label={`Edit method for ${p.name}`}
                        value={editDraft.payment_method}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            payment_method: e.target.value as PaymentMethod,
                          })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      >
                        {PAYMENT_METHODS.map((pm) => (
                          <option key={pm.value} value={pm.value}>
                            {pm.label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={`Edit account for ${p.name}`}
                        value={editDraft.payment_account_id}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, payment_account_id: e.target.value })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      >
                        <option value="">No Account</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={`Edit notes for ${p.name}`}
                        type="text"
                        placeholder="Notes"
                        value={editDraft.notes}
                        onChange={(e) => setEditDraft({ ...editDraft, notes: e.target.value })}
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-4">
                        <label className="flex items-center gap-1.5 text-slate-700">
                          <input
                            type="checkbox"
                            checked={editDraft.autopay}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, autopay: e.target.checked })
                            }
                          />
                          Auto-Pay
                        </label>
                        <label className="flex items-center gap-1.5 text-slate-700">
                          <input
                            type="checkbox"
                            checked={editDraft.is_active}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, is_active: e.target.checked })
                            }
                          />
                          Active
                        </label>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const dayNum = Number(editDraft.due_day);
                            if (
                              !editDraft.name.trim() ||
                              !editDraft.amount ||
                              !Number.isInteger(dayNum) ||
                              dayNum < 1 ||
                              dayNum > 31
                            ) {
                              return;
                            }
                            const ok = await onUpdatePayment(p.id, {
                              name: editDraft.name.trim(),
                              amount: editDraft.amount,
                              due_day: dayNum,
                              category_name: editDraft.category_name,
                              payment_method: editDraft.payment_method,
                              payment_account_id: editDraft.payment_account_id || null,
                              autopay: editDraft.autopay,
                              is_active: editDraft.is_active,
                              notes: editDraft.notes.trim(),
                            });
                            if (ok) {
                              setEditingId(null);
                              setEditDraft(null);
                            }
                          }}
                          className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white"
                        >
                          Save Recurring
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditDraft(null);
                          }}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </li>
                );
              }

              return (
                <li
                  key={p.id}
                  className={`flex flex-wrap items-center justify-between gap-2 py-2.5 ${
                    !p.is_active ? "opacity-60" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs text-slate-500">{dueIso}</span>
                    <span className="font-medium text-slate-900">{p.name}</span>
                    {p.category_name && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-700">
                        {p.category_name}
                      </span>
                    )}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] capitalize text-slate-600">
                      {String(p.payment_method).replaceAll("_", " ")}
                    </span>
                    {linkedAcc && (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] text-indigo-700">
                        {linkedAcc.name}
                      </span>
                    )}
                    {p.autopay && (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">
                        Auto-Pay
                      </span>
                    )}
                    {!p.is_active && (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] text-slate-600">
                        paused
                      </span>
                    )}
                    {isPaid && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Paid ✓
                      </span>
                    )}
                    {p.notes && <span className="text-xs text-slate-500">• {p.notes}</span>}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-semibold text-slate-900">
                      {formatCurrency(p.amount, currency)}
                    </span>
                    {p.is_active && !isPaid && (
                      <button
                        type="button"
                        disabled={!isAuthenticated}
                        onClick={() => void onLogPaid(p.id, { month_year: monthYear })}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        Log Paid
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!isAuthenticated}
                      onClick={() => void onUpdatePayment(p.id, { is_active: !p.is_active })}
                      className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {p.is_active ? "Pause" : "Resume"}
                    </button>
                    <button
                      type="button"
                      disabled={!isAuthenticated}
                      onClick={() => {
                        setEditingId(p.id);
                        setEditDraft({
                          name: p.name,
                          amount: p.amount,
                          due_day: String(p.due_day),
                          category_name: p.category_name,
                          payment_method: (p.payment_method as PaymentMethod) || "debit",
                          payment_account_id: p.payment_account_id ?? "",
                          autopay: p.autopay,
                          is_active: p.is_active,
                          notes: p.notes,
                        });
                      }}
                      className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={!isAuthenticated}
                      onClick={() => void onDeletePayment(p.id)}
                      className="rounded border border-red-200 px-2 py-0.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CollapsibleCard>
    </div>
  );
}
