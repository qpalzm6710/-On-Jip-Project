"""Demo router tested in isolation with real temporary SQLite persistence."""

from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from app.db.models import Base, Household
from app.db.session import create_database
from app.domain.enums import DemoScenario, Mode
from app.routers import demo
from app.routers.deps import current_household, get_db, get_settings_dep
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session


@pytest.fixture
def app_db(tmp_path, test_database_url):
    engine, _ = create_database(test_database_url(f"sqlite:///{(tmp_path / 'demo.db').as_posix()}"))
    Base.metadata.create_all(engine)
    now = datetime.now(UTC)
    with Session(engine) as db:
        for hid in ("own", "other"):
            db.add(
                Household(
                    id=hid,
                    mode="demo",
                    dong_code=None,
                    has_cooling="unknown",
                    heating_type="unknown",
                    housing_type="unknown",
                    demo_scenario=None,
                    demo_scenario_set_at=None,
                    created_at=now,
                    updated_at=now,
                )
            )
        db.commit()
        app = FastAPI()
        app.include_router(demo.router)
        app.dependency_overrides[get_settings_dep] = lambda: SimpleNamespace(app_mode=Mode.DEMO)
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[current_household] = lambda: db.get(Household, "own")
        with TestClient(app) as client:
            yield app, client, db, engine
    engine.dispose()


def test_list_and_persist_only_current_household(app_db):
    _, client, db, engine = app_db
    response = client.get("/api/v1/demo/scenarios")
    assert response.status_code == 200
    assert response.json()["current"] == "ventilate_ok"  # QA X5: home default, DB stays null
    assert {item["id"] for item in response.json()["items"]} == {s.value for s in DemoScenario}
    before = datetime.now(UTC)
    response = client.put("/api/v1/demo/scenario", json={"scenario": "rain_block"})
    after = datetime.now(UTC)
    assert response.status_code == 200
    assert response.json()["current"] == "rain_block"
    assert client.get("/api/v1/demo/scenarios").json()["current"] == "rain_block"
    with Session(engine) as independent:
        own = independent.get(Household, "own")
        assert own.demo_scenario == "rain_block"
        assert before <= own.demo_scenario_set_at.replace(tzinfo=UTC) <= after
        assert independent.get(Household, "other").demo_scenario is None
    assert db.get(Household, "own").mode == "demo"


@pytest.mark.parametrize(
    "method,path", [("get", "/api/v1/demo/scenarios"), ("put", "/api/v1/demo/scenario")]
)
def test_live_double_guard(app_db, method, path):
    app, client, db, _ = app_db
    app.dependency_overrides[get_settings_dep] = lambda: SimpleNamespace(app_mode=Mode.LIVE)

    # Guard runs before resolving a household.
    def must_not_resolve():
        raise AssertionError("live request reached household lookup")

    app.dependency_overrides[current_household] = must_not_resolve
    response = client.request(method, path, json={"scenario": "heat_alert"})
    assert response.status_code == 404
    assert db.get(Household, "own").demo_scenario is None


def test_auth_and_validation(app_db):
    app, client, db, _ = app_db
    assert client.put("/api/v1/demo/scenario", json={"scenario": "invalid"}).status_code == 422
    assert db.get(Household, "own").demo_scenario is None

    def unauthorized():
        raise HTTPException(status_code=401, detail="AUTH_REQUIRED")

    app.dependency_overrides[current_household] = unauthorized
    assert client.get("/api/v1/demo/scenarios").status_code == 401
    assert client.put("/api/v1/demo/scenario", json={"scenario": "cold_alert"}).status_code == 401
