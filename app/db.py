"""
Purpose: Configure SQLAlchemy engine, session factory, and database lifecycle dependencies.
Role: repository
Patterns: repository-pattern
Tests: tests/test_health.py
Invariants: All database sessions are explicitly closed after each request; SQLite enables FK checks.
"""

from __future__ import annotations

import os
from collections.abc import Generator

from sqlalchemy import Engine, create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


class Base(DeclarativeBase):
    """Declarative base for all Money Plan relational models."""


def get_database_url() -> str:
    """Resolve DATABASE_URL from environment with a local SQLite fallback for dev."""
    return os.environ.get("DATABASE_URL", "sqlite+pysqlite:///./money_plan_dev.db")


def build_engine(database_url: str | None = None) -> Engine:
    """Create a SQLAlchemy engine with PostgreSQL or SQLite-compatible settings."""
    url = database_url or get_database_url()
    connect_args: dict[str, object] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    engine = create_engine(url, future=True, pool_pre_ping=True, connect_args=connect_args)

    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection: object, _connection_record: object) -> None:
            cursor = dbapi_connection.cursor()  # type: ignore[attr-defined]
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


_engine: Engine | None = None
_session_factory: sessionmaker[Session] | None = None


def configure_database(database_url: str | None = None) -> Engine:
    """Initialize or replace the module-level engine and session factory."""
    global _engine, _session_factory
    _engine = build_engine(database_url)
    _session_factory = sessionmaker(
        bind=_engine, autoflush=False, autocommit=False, expire_on_commit=False
    )
    return _engine


def get_engine() -> Engine:
    """Return the configured SQLAlchemy engine, initializing lazily if needed."""
    global _engine
    if _engine is None:
        configure_database()
    assert _engine is not None
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    """Return the configured sessionmaker, initializing lazily if needed."""
    global _session_factory
    if _session_factory is None:
        configure_database()
    assert _session_factory is not None
    return _session_factory


def init_db(engine: Engine | None = None) -> None:
    """Create all declared tables and apply additive column checks for existing dev databases."""
    import app.models  # noqa: F401

    target = engine or get_engine()
    Base.metadata.create_all(bind=target)

    # Ensure additive columns exist on pre-existing local SQLite/dev databases
    inspector = inspect(target)
    table_names = set(inspector.get_table_names())
    if "transactions" in table_names:
        existing_cols = {col["name"] for col in inspector.get_columns("transactions")}
        with target.begin() as conn:
            if "payment_method" not in existing_cols:
                conn.execute(
                    text(
                        "ALTER TABLE transactions ADD COLUMN payment_method VARCHAR(32) NOT NULL DEFAULT 'debit'"
                    )
                )
            if "payment_account_id" not in existing_cols:
                conn.execute(
                    text("ALTER TABLE transactions ADD COLUMN payment_account_id VARCHAR(36)")
                )
    for table in ("income_sources", "paycheck_records", "gig_jobs"):
        if table in table_names:
            existing_cols = {col["name"] for col in inspector.get_columns(table)}
            if "payment_account_id" not in existing_cols:
                with target.begin() as conn:
                    conn.execute(
                        text(f"ALTER TABLE {table} ADD COLUMN payment_account_id VARCHAR(36)")
                    )


def check_db_health(db: Session) -> bool:
    """Run a lightweight SELECT 1 probe to verify database connectivity."""
    db.execute(text("SELECT 1"))
    return True


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a request-scoped SQLAlchemy session."""
    factory = get_session_factory()
    db = factory()
    try:
        yield db
    finally:
        db.close()
