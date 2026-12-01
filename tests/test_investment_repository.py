from decimal import Decimal

from sqlalchemy.orm import Session

from app.repositories.investment_repository import InvestmentRepository
from app.repositories.user_repository import UserRepository


def test_investment_repository_tenant_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="inv1@example.com", display_name="I1", password_hash="scrypt$a$b")
    u2 = users.create(email="inv2@example.com", display_name="I2", password_hash="scrypt$a$b")
    repo = InvestmentRepository(db_session)
    h = repo.create_holding(
        user_id=u1.id,
        account_name="IRA",
        asset_class="etf",
        ticker_or_label="VTI",
        current_value=Decimal("8000.00"),
        expected_annual_return_pct=Decimal("7.00"),
        monthly_contribution=Decimal("200.00"),
        currency="USD",
        compounding_frequency="monthly",
        linked_category_id=None,
    )
    assert repo.get_holding(u1.id, h.id) is not None
    assert repo.get_holding(u2.id, h.id) is None
