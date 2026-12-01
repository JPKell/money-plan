"""
Purpose: Provide reusable date-range validation enforcing 5 years back and 30 years forward from today.
Role: util
Patterns: none
Tests: tests/test_date_validation.py
Invariants: Pure stateless calendar math handling leap days safely; never allows year typos like 0008 or 9999.
"""

from __future__ import annotations

import calendar
from datetime import date, datetime
from typing import Annotated

from pydantic import AfterValidator

MIN_YEARS_PAST = 5
MAX_YEARS_FUTURE = 30


def _shift_years(base: date, delta_years: int) -> date:
    """Shift a calendar date by delta_years, clamping Feb 29 to Feb 28 on non-leap target years."""
    target_year = base.year + delta_years
    last_day = calendar.monthrange(target_year, base.month)[1]
    return date(target_year, base.month, min(base.day, last_day))


def allowed_date_bounds(reference: date | None = None) -> tuple[date, date]:
    """Return inclusive (min_date, max_date) bounds: 5 years back and 30 years forward from reference."""
    today = reference or date.today()
    return _shift_years(today, -MIN_YEARS_PAST), _shift_years(today, MAX_YEARS_FUTURE)


def validate_allowed_date(value: date) -> date:
    """Validate that value falls within 5 years in the past through 30 years in the future."""
    min_date, max_date = allowed_date_bounds()
    if value < min_date or value > max_date:
        raise ValueError(
            f"Date {value.isoformat()} is out of range; must be between "
            f"{min_date.isoformat()} and {max_date.isoformat()} "
            f"(up to {MIN_YEARS_PAST} years back and {MAX_YEARS_FUTURE} years forward)."
        )
    return value


def validate_allowed_datetime(value: datetime) -> datetime:
    """Validate that a datetime's calendar date falls within the allowed [-5y, +30y] range."""
    validate_allowed_date(value.date())
    return value


ValidatedDate = Annotated[date, AfterValidator(validate_allowed_date)]
ValidatedDateTime = Annotated[datetime, AfterValidator(validate_allowed_datetime)]
