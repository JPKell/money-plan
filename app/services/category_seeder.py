"""
Purpose: Seed comprehensive default spending plan categories on plan creation.
Role: service
Patterns: service-layer
Tests: tests/test_category_seeder.py
Invariants: All seeded categories are marked is_system_template=True and remain user-editable/removable.
"""

from __future__ import annotations

from decimal import Decimal

from app.models import BudgetCategory
from app.repositories.spending_plan_repository import SpendingPlanRepository

DEFAULT_CATEGORIES: tuple[tuple[str, str], ...] = (
    # Fixed Essentials (fixed_essential)
    ("Housing (Rent/Mortgage)", "fixed_essential"),
    ("Utilities (Electricity, Gas, Water)", "fixed_essential"),
    ("Internet & Phone", "fixed_essential"),
    ("Insurance (Health, Auto, Renter's/Home)", "fixed_essential"),
    ("Childcare/Dependent Care", "fixed_essential"),
    ("Taxes/Required Deductions", "fixed_essential"),
    # Variable Living (variable)
    ("Groceries", "variable"),
    ("Household Supplies", "variable"),
    ("Transportation & Fuel/Transit", "variable"),
    ("Medical/Pharmacy & Copays", "variable"),
    ("Clothing & Personal Care", "variable"),
    ("Dining Out / Coffee", "variable"),
    ("Entertainment & Recreation", "variable"),
    ("Pet Care", "variable"),
    ("Gifts & Holidays", "variable"),
    # Debt & Pressure Relief (debt_payment)
    ("Credit Card Minimums", "debt_payment"),
    ("Personal/Unsecured Loans", "debt_payment"),
    ("Medical Debt Payments", "debt_payment"),
    ("Tax/Back-Owed Payment Plans", "debt_payment"),
    ("Pressure Relief Pool (Extra Principal)", "debt_payment"),
    # Savings & Recovery (savings)
    ("Prudent Reserve (Emergency Fund)", "savings"),
    ("Sinking Funds (Annual/Irregular Bills)", "savings"),
    ("Retirement/Long-Term Savings", "savings"),
)


def seed_default_categories(
    repo: SpendingPlanRepository,
    *,
    user_id: str,
    plan_id: str,
) -> list[BudgetCategory]:
    """Seed the default category baseline for a newly created spending plan."""
    records = [
        BudgetCategory(
            user_id=user_id,
            plan_id=plan_id,
            name=name,
            type=cat_type,
            planned_amount=Decimal("0.00"),
            sort_order=idx,
            is_system_template=True,
            is_archived=False,
        )
        for idx, (name, cat_type) in enumerate(DEFAULT_CATEGORIES, start=1)
    ]
    return repo.bulk_create_categories(records)
