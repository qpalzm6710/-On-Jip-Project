"""Portable database engines, explicit migrations and request schema checks."""

from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi import HTTPException
from sqlalchemy import create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.settings import REPO_ROOT


def normalize_database_url(url):
    url = make_url(url)
    if url.drivername in {"postgres", "postgresql"}:
        url = url.set(drivername="postgresql+psycopg")
    return url


def migration_config():
    cfg = Config(str(REPO_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(REPO_ROOT / "migrations"))
    return cfg


def migrate_database(engine):
    """Run only from deployment tooling or test setup, never application startup."""
    cfg = migration_config()
    with engine.begin() as connection:
        before = MigrationContext.configure(connection).get_current_heads()
        cfg.attributes["connection"] = connection
        command.upgrade(cfg, "head")
        after = MigrationContext.configure(connection).get_current_heads()
    return before, after


def create_database(url, *, settings=None, require_schema=False):
    url = normalize_database_url(url)
    options = {"hide_parameters": True}
    if url.get_backend_name() == "sqlite":
        options["connect_args"] = {"check_same_thread": False, "timeout": 30}
    elif url.get_backend_name() == "postgresql":
        options.update(
            pool_size=getattr(settings, "db_pool_size", 1),
            max_overflow=getattr(settings, "db_max_overflow", 1),
            pool_timeout=getattr(settings, "db_pool_timeout_s", 5),
            pool_pre_ping=True,
            connect_args={
                "connect_timeout": getattr(settings, "db_connect_timeout_s", 5),
                "prepare_threshold": None,
            },
        )
    engine = create_engine(url, **options)

    if url.get_backend_name() == "sqlite":

        @event.listens_for(engine, "connect")
        def configure(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")
            connection.execute("PRAGMA busy_timeout=30000")

    factory = sessionmaker(engine, expire_on_commit=False)
    if require_schema:
        heads = set(ScriptDirectory.from_config(migration_config()).get_heads())

        @event.listens_for(factory, "after_begin")
        def check_schema(session, transaction, connection):
            current = set(MigrationContext.configure(connection).get_current_heads())
            if current != heads:
                raise HTTPException(503, "DB 마이그레이션이 필요합니다.")

    return engine, factory
