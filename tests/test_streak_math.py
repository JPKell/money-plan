from datetime import UTC, date, datetime

from app.utils.streak_math import compute_consecutive_streak, local_today, summarize_calendar_month


def test_timezone_date_boundary_and_streak_continuity() -> None:
    # 02:30 UTC on Nov 23 is still Nov 22 in America/Los_Angeles (UTC-8)
    utc_moment = datetime(2026, 11, 23, 2, 30, tzinfo=UTC)
    assert local_today("UTC", now_utc=utc_moment) == date(2026, 11, 23)
    assert local_today("America/Los_Angeles", now_utc=utc_moment) == date(2026, 11, 22)

    checkins = [
        (date(2026, 11, 18), True),
        (date(2026, 11, 19), True),
        (date(2026, 11, 20), False),  # lapse resets streak
        (date(2026, 11, 21), True),
        (date(2026, 11, 22), True),
        (date(2026, 11, 23), True),
    ]
    current, longest, today_done = compute_consecutive_streak(checkins, today=date(2026, 11, 23))
    assert (current, longest, today_done) == (3, 3, True)

    # Next day before check-in keeps yesterday's streak alive
    current2, longest2, today_done2 = compute_consecutive_streak(checkins, today=date(2026, 11, 24))
    assert (current2, longest2, today_done2) == (3, 3, False)

    # Missing a full day breaks current streak
    current3, longest3, _ = compute_consecutive_streak(checkins, today=date(2026, 11, 25))
    assert (current3, longest3) == (0, 3)

    abst, lapses, total, dim = summarize_calendar_month(checkins, year=2026, month=11)
    assert (abst, lapses, total, dim) == (5, 1, 6, 30)
