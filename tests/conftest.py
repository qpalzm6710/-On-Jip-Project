"""Root test config: never load the developer's real .env (keys) into tests."""

import os
from uuid import uuid4

import pytest

os.environ["ONJIP_ENV_FILE"] = ""
for _name in ("KMA_SERVICE_KEY", "AIRKOREA_SERVICE_KEY", "GGCLIMATE_API_KEY"):
    os.environ.pop(_name, None)


def pytest_configure(config):
    config.addinivalue_line("markers", "unmigrated_db: do not migrate application test databases")


@pytest.fixture
def test_database_url():
    """Map each local test DB to its own disposable Postgres schema when opted in.

    TEST_DATABASE_URL must point at a dedicated test database with CREATE SCHEMA permission.
    Never drops public tables or any schema not created by this fixture.
    """
    from app.db.session import create_database, normalize_database_url
    from sqlalchemy.schema import CreateSchema, DropSchema

    target = os.environ.get("TEST_DATABASE_URL")
    admin = None
    schemas = {}
    if target:
        target = normalize_database_url(target)
        if target.get_backend_name() != "postgresql":
            raise ValueError("TEST_DATABASE_URL must select PostgreSQL")
        admin, _ = create_database(target)

    def resolve(local_url):
        if admin is None:
            return local_url
        key = str(local_url)
        if key not in schemas:
            schema = "onjip_test_" + uuid4().hex
            with admin.begin() as connection:
                connection.execute(CreateSchema(schema))
            schemas[key] = schema
        return target.update_query_dict({"options": f"-csearch_path={schemas[key]}"})

    yield resolve
    if admin is not None:
        try:
            if schemas:
                with admin.begin() as connection:
                    for schema in schemas.values():
                        connection.execute(DropSchema(schema, cascade=True))
        finally:
            admin.dispose()


@pytest.fixture(autouse=True)
def prepare_application_databases(monkeypatch, request, test_database_url):
    """Migrate in test setup, including legacy tests that directly call create_app."""
    from app import main
    from app.db.session import create_database, migrate_database

    engines = []

    def prepared(url, **kwargs):
        engine, factory = create_database(test_database_url(url), **kwargs)
        engines.append(engine)
        if request.node.get_closest_marker("unmigrated_db") is None:
            migrate_database(engine)
        return engine, factory

    monkeypatch.setattr(main, "create_database", prepared)
    yield
    for engine in engines:
        engine.dispose()


def enter_code(client):
    """Issue a fresh participation code straight in the DB and enter it (live needs one)."""
    from app import participation

    state = client.app.state
    with state.session_factory() as db:
        _, code = participation.issue(db, state.settings, state.now())
        db.commit()
    result = client.post("/api/v1/session", json={"code": code})
    assert result.status_code == 204, result.text
    return code
