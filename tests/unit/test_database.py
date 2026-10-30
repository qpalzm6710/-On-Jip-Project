"""SQLite/Postgres portability and deployment migration boundaries."""

import secrets
from datetime import UTC, datetime

import pytest
from app.db.session import create_database, migrate_database, normalize_database_url
from app.main import create_app
from app.settings import Settings
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_normalize_postgres_driver(scheme):
    url = normalize_database_url(f"{scheme}://localhost/test?sslmode=require")
    assert url.drivername == "postgresql+psycopg"
    assert url.query["sslmode"] == "require"


def test_postgres_pool_configuration():
    settings = Settings(APP_MODE="demo", DB_POOL_SIZE=2, DB_MAX_OVERFLOW=0)
    engine, _ = create_database("postgresql://localhost/test", settings=settings)
    try:
        assert engine.pool.size() == 2
        assert engine.pool._max_overflow == 0
        assert engine.pool._pre_ping is True
        assert engine.hide_parameters is True
    finally:
        engine.dispose()


def test_migrations_are_explicit_and_idempotent(tmp_path, test_database_url):
    engine, factory = create_database(test_database_url(f"sqlite:///{tmp_path / 'migration.db'}"))
    try:
        assert inspect(engine).get_table_names() == []
        before, after = migrate_database(engine)
        assert before == ()
        assert after
        assert migrate_database(engine) == (after, after)
        with factory() as session:
            assert session.execute(text("SELECT count(*) FROM households")).scalar_one() == 0
    finally:
        engine.dispose()


@pytest.mark.unmigrated_db
def test_application_does_not_migrate_and_returns_503(tmp_path, monkeypatch):
    from alembic import command

    def forbidden(*args, **kwargs):
        pytest.fail("Application startup must never run migrations")

    monkeypatch.setattr(command, "upgrade", forbidden)
    monkeypatch.setenv("SESSION_SECRET", secrets.token_urlsafe(32))
    settings = Settings(APP_MODE="demo", DATABASE_URL=f"sqlite:///{tmp_path / 'empty.db'}")
    app = create_app(settings)
    with TestClient(app) as client:
        assert inspect(app.state.engine).get_table_names() == []
        result = client.post("/api/v1/session", json={"code": "ABCDEF"})
        assert result.status_code == 503
        assert result.json()["error"]["message"] == "DB 마이그레이션이 필요합니다."


def test_sqlite_foreign_keys_and_busy_timeout(tmp_path):
    engine, _ = create_database(f"sqlite:///{tmp_path / 'pragma.db'}")
    try:
        with engine.connect() as connection:
            assert connection.exec_driver_sql("PRAGMA foreign_keys").scalar_one() == 1
            assert connection.exec_driver_sql("PRAGMA busy_timeout").scalar_one() == 30000
    finally:
        engine.dispose()


def test_startup_opens_no_database_connection(tmp_path, monkeypatch):
    from app import main

    monkeypatch.setenv("SESSION_SECRET", secrets.token_urlsafe(32))
    settings = Settings(APP_MODE="demo", DATABASE_URL=f"sqlite:///{tmp_path / 'startup.db'}")
    engine, factory = create_database(settings.database_url, require_schema=True)

    def forbidden(*args, **kwargs):
        pytest.fail("Application creation must not connect to the database")

    monkeypatch.setattr(main, "create_database", lambda *a, **kw: (engine, factory))
    monkeypatch.setattr(engine, "connect", forbidden)
    try:
        assert create_app(settings).state.engine is engine
    finally:
        engine.dispose()


def test_timestamp_roundtrip_preserves_utc_instant(tmp_path, test_database_url):
    from app.db.models import Household
    from app.routers.deps import utc

    engine, factory = create_database(test_database_url(f"sqlite:///{tmp_path / 'time.db'}"))
    instant = datetime(2026, 10, 26, 1, 2, 3, 456789, tzinfo=UTC)
    try:
        migrate_database(engine)
        with factory() as db:
            db.add(
                Household(
                    id="timestamp-test",
                    mode="demo",
                    has_cooling="unknown",
                    heating_type="unknown",
                    housing_type="unknown",
                    created_at=instant,
                    updated_at=instant,
                )
            )
            db.commit()
        with factory() as db:
            assert utc(db.get(Household, "timestamp-test").created_at) == instant
    finally:
        engine.dispose()
