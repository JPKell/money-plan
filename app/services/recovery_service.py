"""
Purpose: Orchestrate behavioral trigger logging, pattern aggregations, and daily abstinence streaks.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_recovery_service.py
Invariants: Enforces unique (user_id, checkin_date) per day and computes streaks in user's timezone.
"""

from __future__ import annotations

from collections import Counter
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from app.repositories.recovery_repository import RecoveryRepository
from app.repositories.user_repository import UserRepository
from app.schemas.recovery import (
    AbstinenceCheckinCreate,
    AbstinenceCheckinRead,
    CalendarMonthSummary,
    EmotionCount,
    StreakSummary,
    TriggerLogCreate,
    TriggerLogRead,
    TriggerLogUpdate,
    TriggerPatternSummary,
)
from app.utils.errors import AuthorizationError, ConflictError, NotFoundError
from app.utils.income_math import quantize_money
from app.utils.streak_math import compute_consecutive_streak, local_today, summarize_calendar_month


class RecoveryService:
    """Service layer for behavioral trigger logs and zero-debting streaks."""

    def __init__(self, repo: RecoveryRepository, user_repo: UserRepository) -> None:
        self._repo = repo
        self._users = user_repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's recovery records.")

    def log_trigger(
        self, actor_user_id: str, target_user_id: str, payload: TriggerLogCreate
    ) -> TriggerLogRead:
        """Record an emotional/situational spending trigger event."""
        self._enforce_tenant(actor_user_id, target_user_id)
        occurred = payload.occurred_at or datetime.now(UTC)
        rec = self._repo.create_trigger(
            user_id=target_user_id,
            occurred_at=occurred,
            urge_intensity=payload.urge_intensity,
            emotions=payload.emotions,
            situation=payload.situation,
            spent_money=payload.spent_money,
            amount=quantize_money(payload.amount) if payload.amount is not None else None,
            alternative_action=payload.alternative_action,
        )
        return TriggerLogRead.model_validate(rec)

    def list_triggers(
        self, actor_user_id: str, target_user_id: str, *, window_days: int = 30
    ) -> list[TriggerLogRead]:
        """List raw trigger logs belonging strictly to target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        since_dt = datetime.now(UTC) - timedelta(days=window_days)
        return [
            TriggerLogRead.model_validate(r)
            for r in self._repo.list_triggers(target_user_id, since_dt=since_dt)
        ]

    def update_trigger(
        self,
        actor_user_id: str,
        target_user_id: str,
        trigger_id: str,
        payload: TriggerLogUpdate,
    ) -> TriggerLogRead:
        """Update an existing trigger log owned by target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rec = self._repo.get_trigger(target_user_id, trigger_id)
        if rec is None:
            raise NotFoundError("Trigger log not found.", code="TRIGGER_NOT_FOUND")
        fields_set = payload.model_fields_set
        if payload.urge_intensity is not None:
            rec.urge_intensity = payload.urge_intensity
        if payload.emotions is not None:
            rec.emotions = [e.strip().lower() for e in payload.emotions if e.strip()]
        if payload.situation is not None:
            rec.situation = payload.situation
        if payload.spent_money is not None:
            rec.spent_money = payload.spent_money
            if not payload.spent_money and "amount" not in fields_set:
                rec.amount = None
        if "amount" in fields_set:
            rec.amount = quantize_money(payload.amount) if payload.amount is not None else None
        if payload.alternative_action is not None:
            rec.alternative_action = payload.alternative_action
        return TriggerLogRead.model_validate(self._repo.save_trigger(rec))

    def delete_trigger(self, actor_user_id: str, target_user_id: str, trigger_id: str) -> None:
        """Completely delete a trigger log owned by target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rec = self._repo.get_trigger(target_user_id, trigger_id)
        if rec is None:
            raise NotFoundError("Trigger log not found.", code="TRIGGER_NOT_FOUND")
        self._repo.delete_trigger(rec)

    def summarize_triggers(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        window_days: int = 30,
        allow_delegated_read: bool = False,
    ) -> TriggerPatternSummary:
        """Compute time-windowed top emotions and urge-to-spend conversion rate."""
        if not allow_delegated_read:
            self._enforce_tenant(actor_user_id, target_user_id)
        since_dt = datetime.now(UTC) - timedelta(days=window_days)
        logs = self._repo.list_triggers(target_user_id, since_dt=since_dt)
        total = len(logs)
        spent_count = sum(1 for r in logs if r.spent_money)
        conversion = (
            quantize_money((Decimal(spent_count) / Decimal(total)) * Decimal("100"))
            if total > 0
            else Decimal("0.00")
        )
        avg_urge = (
            quantize_money(Decimal(sum(r.urge_intensity for r in logs)) / Decimal(total))
            if total > 0
            else Decimal("0.00")
        )
        counts: Counter[str] = Counter()
        for r in logs:
            for emo in r.emotions:
                counts[emo.strip().lower()] += 1
        top_emotions = [EmotionCount(emotion=e, count=c) for e, c in counts.most_common(5)]
        return TriggerPatternSummary(
            window_days=window_days,
            total_triggers=total,
            spent_count=spent_count,
            urge_to_spend_conversion_rate=conversion,
            average_urge_intensity=avg_urge,
            top_emotions=top_emotions,
        )

    def submit_checkin(
        self,
        actor_user_id: str,
        target_user_id: str,
        payload: AbstinenceCheckinCreate,
        *,
        now_utc: datetime | None = None,
    ) -> AbstinenceCheckinRead:
        """Submit a daily zero-debting commitment, enforcing one record per user per day."""
        self._enforce_tenant(actor_user_id, target_user_id)
        user = self._users.get_by_id(target_user_id)
        if user is None:
            raise NotFoundError("User not found.", code="USER_NOT_FOUND")
        checkin_date = payload.checkin_date or local_today(user.timezone, now_utc=now_utc)
        existing = self._repo.get_checkin_by_date(target_user_id, checkin_date)
        if existing is not None:
            raise ConflictError(
                f"Abstinence check-in already recorded for {checkin_date.isoformat()}.",
                code="DUPLICATE_DAILY_CHECKIN",
            )
        rec = self._repo.create_checkin(
            user_id=target_user_id,
            checkin_date=checkin_date,
            is_abstinent=payload.is_abstinent,
            reflection_note=payload.reflection_note,
        )
        return AbstinenceCheckinRead.model_validate(rec)

    def get_streak_summary(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        month_year: str | None = None,
        now_utc: datetime | None = None,
        allow_delegated_read: bool = False,
    ) -> StreakSummary:
        """Compute current/longest streaks and calendar-month summary in user's timezone."""
        if not allow_delegated_read:
            self._enforce_tenant(actor_user_id, target_user_id)
        user = self._users.get_by_id(target_user_id)
        if user is None:
            raise NotFoundError("User not found.", code="USER_NOT_FOUND")
        today = local_today(user.timezone, now_utc=now_utc)
        if month_year:
            year_s, month_s = month_year.split("-")
            year, month = int(year_s), int(month_s)
        else:
            year, month = today.year, today.month
            month_year = f"{year:04d}-{month:02d}"

        checkins = self._repo.list_checkins(target_user_id)
        pairs = [(c.checkin_date, c.is_abstinent) for c in checkins]
        current, longest, checked_today = compute_consecutive_streak(pairs, today=today)
        abst_days, lapse_days, checked_days, days_in_month = summarize_calendar_month(
            pairs, year=year, month=month
        )
        return StreakSummary(
            timezone=user.timezone,
            today_local=today,
            current_streak_days=current,
            longest_streak_days=longest,
            checked_in_today=checked_today,
            month_summary=CalendarMonthSummary(
                month_year=month_year,
                abstinent_days=abst_days,
                lapse_days=lapse_days,
                checked_in_days=checked_days,
                days_in_month=days_in_month,
            ),
        )
