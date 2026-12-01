"""
Purpose: Query tenant-scoped historical field values for AJAX autocomplete across transactions, bills, income, accounts, debts, and investments.
Role: repository
Patterns: repository-pattern
Tests: tests/test_suggestion_service.py
Invariants: Every query scopes strictly by user_id and escapes SQL LIKE wildcard characters.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    BudgetCategory,
    Debt,
    GigJob,
    IncomeSource,
    InvestmentHolding,
    PaymentAccount,
    RecurringPayment,
    Transaction,
)
from app.schemas.suggestion import SuggestionField


def _escape_like(query: str) -> str:
    return query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class SuggestionRepository:
    """Read-only SQLAlchemy repository aggregating per-user autocomplete candidates."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def fetch_raw_candidates(
        self,
        user_id: str,
        field: SuggestionField,
        query: str,
    ) -> list[tuple[str, str | None]]:
        """Return (value, optional_hint) tuples matching query strictly scoped to user_id."""
        pattern = f"%{_escape_like(query)}%" if query else None

        if field == "merchant":
            return self._fetch_merchants(user_id, pattern)
        if field == "transaction_notes":
            return self._fetch_transaction_notes(user_id, pattern)
        if field == "category_name":
            return self._fetch_simple_column(
                BudgetCategory, BudgetCategory.name, user_id, pattern
            )
        if field == "recurring_name":
            return self._fetch_recurring_and_merchants(user_id, pattern)
        if field == "recurring_notes":
            return self._fetch_simple_column(
                RecurringPayment, RecurringPayment.notes, user_id, pattern
            )
        if field == "gig_label":
            return self._fetch_simple_column(GigJob, GigJob.label, user_id, pattern)
        if field == "income_source_name":
            return self._fetch_simple_column(
                IncomeSource, IncomeSource.name, user_id, pattern
            )
        if field == "institution":
            return self._fetch_simple_column(
                PaymentAccount, PaymentAccount.institution, user_id, pattern
            )
        if field == "creditor_name":
            return self._fetch_simple_column(Debt, Debt.creditor_name, user_id, pattern)
        if field == "investment_account":
            return self._fetch_simple_column(
                InvestmentHolding, InvestmentHolding.account_name, user_id, pattern
            )
        return self._fetch_simple_column(
            InvestmentHolding, InvestmentHolding.ticker_or_label, user_id, pattern
        )

    def _fetch_merchants(
        self, user_id: str, pattern: str | None
    ) -> list[tuple[str, str | None]]:
        stmt = (
            select(Transaction.merchant, BudgetCategory.name)
            .outerjoin(BudgetCategory, Transaction.category_id == BudgetCategory.id)
            .where(Transaction.user_id == user_id, Transaction.merchant != "")
            .order_by(Transaction.date.desc(), Transaction.created_at.desc())
        )
        if pattern is not None:
            stmt = stmt.where(Transaction.merchant.ilike(pattern, escape="\\"))
        rows: list[tuple[str, str | None]] = [
            (str(m).strip(), str(cat).strip() if cat else None)
            for m, cat in self._db.execute(stmt).all()
            if m and str(m).strip()
        ]

        rec_stmt = (
            select(RecurringPayment.name, RecurringPayment.category_name)
            .where(RecurringPayment.user_id == user_id, RecurringPayment.name != "")
            .order_by(RecurringPayment.updated_at.desc())
        )
        if pattern is not None:
            rec_stmt = rec_stmt.where(RecurringPayment.name.ilike(pattern, escape="\\"))
        for rname, rcat in self._db.execute(rec_stmt).all():
            if rname and str(rname).strip():
                rows.append((str(rname).strip(), str(rcat).strip() if rcat else None))
        return rows

    def _fetch_recurring_and_merchants(
        self, user_id: str, pattern: str | None
    ) -> list[tuple[str, str | None]]:
        return self._fetch_merchants(user_id, pattern)

    def _fetch_transaction_notes(
        self, user_id: str, pattern: str | None
    ) -> list[tuple[str, str | None]]:
        stmt = select(Transaction.notes).where(
            Transaction.user_id == user_id, Transaction.notes != ""
        )
        if pattern is not None:
            stmt = stmt.where(Transaction.notes.ilike(pattern, escape="\\"))
        out: list[tuple[str, str | None]] = []
        for (raw_note,) in self._db.execute(stmt).all():
            note = str(raw_note).strip()
            if not note or note.startswith("recurring_id:"):
                continue
            out.append((note, None))
        return out

    def _fetch_simple_column(
        self,
        model: Any,
        column: Any,
        user_id: str,
        pattern: str | None,
    ) -> list[tuple[str, str | None]]:
        stmt = select(column).where(model.user_id == user_id, column != "")
        if pattern is not None:
            stmt = stmt.where(column.ilike(pattern, escape="\\"))
        return [
            (str(val).strip(), None)
            for (val,) in self._db.execute(stmt).all()
            if val and str(val).strip()
        ]

    @staticmethod
    def rank_candidates(
        raw_rows: list[tuple[str, str | None]],
        query: str,
        limit: int,
    ) -> list[tuple[str, int, str | None]]:
        """Deduplicate case-insensitively, preserve the most recent hint, and rank by prefix, count, then alpha."""
        counts: dict[str, int] = defaultdict(int)
        casing_counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        latest_hint: dict[str, str] = {}

        for val, hint in raw_rows:
            norm = val.lower()
            counts[norm] += 1
            casing_counts[norm][val] += 1
            if hint and norm not in latest_hint:
                latest_hint[norm] = hint

        q_lower = query.lower()
        ranked: list[tuple[int, int, str, str | None]] = []
        for norm, total in counts.items():
            best_casing = max(
                casing_counts[norm].items(), key=lambda kv: (kv[1], kv[0])
            )[0]
            best_hint = latest_hint.get(norm)
            prefix_rank = 0 if (q_lower and norm.startswith(q_lower)) else 1
            ranked.append((prefix_rank, -total, best_casing, best_hint))

        ranked.sort(key=lambda r: (r[0], r[1], r[2].lower()))
        return [(val, -neg_cnt, hint) for _, neg_cnt, val, hint in ranked[:limit]]

    @staticmethod
    def rank_merchant_category_candidates(
        raw_rows: list[tuple[str, str | None]],
        query: str,
        limit: int,
    ) -> list[tuple[str, int, str | None]]:
        """Return one option per (merchant, category) combo, grouped by merchant with most recent category first."""
        merchant_totals: dict[str, int] = defaultdict(int)
        merchant_casings: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        pair_counts: dict[tuple[str, str], int] = defaultdict(int)
        pair_first_seen: dict[tuple[str, str], int] = {}
        hint_casings: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        merchant_hints: dict[str, set[str]] = defaultdict(set)

        for idx, (val, hint) in enumerate(raw_rows):
            norm_val = val.lower()
            norm_hint = hint.lower() if hint else ""
            merchant_totals[norm_val] += 1
            merchant_casings[norm_val][val] += 1
            pair = (norm_val, norm_hint)
            pair_counts[pair] += 1
            if pair not in pair_first_seen:
                pair_first_seen[pair] = idx
            if hint:
                hint_casings[norm_hint][hint] += 1
                merchant_hints[norm_val].add(norm_hint)

        q_lower = query.lower()
        ranked: list[tuple[int, int, str, int, int, str, str, str | None]] = []
        for (norm_val, norm_hint), cnt in pair_counts.items():
            # Omit uncategorized row if this merchant already has categorized entries
            if norm_hint == "" and merchant_hints[norm_val]:
                continue
            best_merchant = max(
                merchant_casings[norm_val].items(), key=lambda kv: (kv[1], kv[0])
            )[0]
            best_hint = (
                max(hint_casings[norm_hint].items(), key=lambda kv: (kv[1], kv[0]))[0]
                if norm_hint
                else None
            )
            prefix_rank = 0 if (q_lower and norm_val.startswith(q_lower)) else 1
            ranked.append(
                (
                    prefix_rank,
                    -merchant_totals[norm_val],
                    best_merchant.lower(),
                    pair_first_seen[(norm_val, norm_hint)],
                    -cnt,
                    (best_hint or "").lower(),
                    best_merchant,
                    best_hint,
                )
            )

        ranked.sort(key=lambda r: (r[0], r[1], r[2], r[3], r[4], r[5]))
        return [(val, -neg_cnt, hint) for _, _, _, _, neg_cnt, _, val, hint in ranked[:limit]]

    def list_distinct_merchants(
        self, user_id: str
    ) -> list[tuple[str, int, int, str | None, list[str]]]:
        """Return exact distinct trimmed merchant/payee spellings with counts and all used categories."""
        tx_counts: dict[str, int] = defaultdict(int)
        rec_counts: dict[str, int] = defaultdict(int)
        cats_by_name: dict[str, list[str]] = defaultdict(list)
        seen_cats: dict[str, set[str]] = defaultdict(set)

        tx_stmt = (
            select(Transaction.merchant, BudgetCategory.name)
            .outerjoin(BudgetCategory, Transaction.category_id == BudgetCategory.id)
            .where(Transaction.user_id == user_id, Transaction.merchant != "")
            .order_by(Transaction.date.desc(), Transaction.created_at.desc())
        )
        for m, cat in self._db.execute(tx_stmt).all():
            name = str(m).strip() if m else ""
            if not name:
                continue
            tx_counts[name] += 1
            cleaned_cat = str(cat).strip() if cat else ""
            if cleaned_cat and cleaned_cat.lower() not in seen_cats[name]:
                seen_cats[name].add(cleaned_cat.lower())
                cats_by_name[name].append(cleaned_cat)

        rec_stmt = (
            select(RecurringPayment.name, RecurringPayment.category_name)
            .where(RecurringPayment.user_id == user_id, RecurringPayment.name != "")
            .order_by(RecurringPayment.updated_at.desc())
        )
        for rname, rcat in self._db.execute(rec_stmt).all():
            name = str(rname).strip() if rname else ""
            if not name:
                continue
            rec_counts[name] += 1
            cleaned_cat = str(rcat).strip() if rcat else ""
            if cleaned_cat and cleaned_cat.lower() not in seen_cats[name]:
                seen_cats[name].add(cleaned_cat.lower())
                cats_by_name[name].append(cleaned_cat)

        all_names = set(tx_counts.keys()) | set(rec_counts.keys())
        rows = [
            (
                name,
                tx_counts[name],
                rec_counts[name],
                cats_by_name[name][0] if cats_by_name[name] else None,
                cats_by_name[name],
            )
            for name in all_names
        ]
        rows.sort(key=lambda r: (-(r[1] + r[2]), r[0].lower(), r[0]))
        return rows

    def merge_merchants(
        self,
        user_id: str,
        *,
        source_names: list[str],
        target_name: str,
        include_recurring: bool = True,
    ) -> tuple[int, int]:
        """Atomically rename all matching transactions (and optionally recurring bills) for user_id."""
        if not source_names:
            return 0, 0

        tx_rows = (
            self._db.execute(
                select(Transaction).where(
                    Transaction.user_id == user_id,
                    func.trim(Transaction.merchant).in_(source_names),
                )
            )
            .scalars()
            .all()
        )
        for tx in tx_rows:
            tx.merchant = target_name

        rec_updated = 0
        if include_recurring:
            rec_rows = (
                self._db.execute(
                    select(RecurringPayment).where(
                        RecurringPayment.user_id == user_id,
                        func.trim(RecurringPayment.name).in_(source_names),
                    )
                )
                .scalars()
                .all()
            )
            for rec in rec_rows:
                rec.name = target_name
            rec_updated = len(rec_rows)

        self._db.commit()
        return len(tx_rows), rec_updated
