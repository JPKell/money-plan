"""
Purpose: Pure timezone-aware date, consecutive abstinence streak, and calendar-month summary math.
Role: util
Patterns: none
Tests: tests/test_streak_math.py
Invariants: Pure stateless functions; falls back safely to UTC only when timezone string is invalid.
"""

from __future__ import annotations

import calendar
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def local_today(timezone_name: str, *, now_utc: datetime | None = None) -> date:
    """Resolve today's calendar date in the user's configured IANA timezone."""
    ref = now_utc or datetime.now(UTC)
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=UTC)
    try:
        tz = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("UTC")
    return ref.astimezone(tz).date()


def compute_consecutive_streak(
    checkins: Sequence[tuple[date, bool]],
    *,
    today: date,
) -> tuple[int, int, bool]:
    """Compute (current_streak_days, longest_streak_days, checked_in_today).

    A current streak stays alive if the user checked in abstinent today OR yesterday
    (when today's check-in has not yet been submitted).
    """
    by_date: dict[date, bool] = dict(checkins)
    checked_in_today = today in by_date

    # Compute longest consecutive abstinent streak across all recorded dates
    abstinent_dates = sorted(d for d, ok in by_date.items() if ok)
    longest = 0
    run = 0
    prev: date | None = None
    for d in abstinent_dates:
        if prev is not None and d == prev + timedelta(days=1):
            run += 1
        else:
            run = 1
        if run > longest:
            longest = run
        prev = d

    # Compute current active streak anchored at today (or yesterday if today not logged yet)
    if today in by_date:
        if not by_date[today]:
            return 0, longest, True
        cursor = today
    elif (today - timedelta(days=1)) in by_date and by_date[today - timedelta(days=1)]:
        cursor = today - timedelta(days=1)
    else:
        return 0, longest, checked_in_today

    current = 0
    while by_date.get(cursor, False):
        current += 1
        cursor -= timedelta(days=1)
    return current, longest, checked_in_today


def summarize_calendar_month(
    checkins: Sequence[tuple[date, bool]],
    *,
    year: int,
    month: int,
) -> tuple[int, int, int, int]:
    """Compute (abstinent_days, lapse_days, checked_in_days, days_in_month) for a calendar month."""
    days_in_month = calendar.monthrange(year, month)[1]
    in_month = [(d, ok) for d, ok in checkins if d.year == year and d.month == month]
    abstinent_days = sum(1 for _, ok in in_month if ok)
    lapse_days = sum(1 for _, ok in in_month if not ok)
    return abstinent_days, lapse_days, len(in_month), days_in_month
