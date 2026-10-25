"""Master integration: demo refresh keeps the same recommendation and stored answers."""

from datetime import UTC, datetime

from app.main import create_app
from app.settings import Settings
from fastapi.testclient import TestClient

CSV = (
    "dong_code,sido,sigungu,eupmyeondong,nx,ny,lon,lat\n"
    "4111156000,경기도,수원시장안구,파장동,60,121,127.0,37.3\n"
)


def make_client(tmp_path, mode="demo", clock=None):
    csv = tmp_path / "grid.csv"
    csv.write_text(CSV, encoding="utf-8")
    s = Settings(
        APP_MODE=mode,
        SESSION_SECRET="s" * 32,
        ADMIN_DEMO_PASSWORD="pw-demo",
        DATABASE_URL=f"sqlite:///{(tmp_path / 'db.sqlite').as_posix()}",
        REGION_CSV_PATH=str(csv),
    )
    overrides = {"clock": clock} if clock else None
    return TestClient(create_app(s, deps_overrides=overrides))


def test_demo_refresh_reuses_recommendation_and_keeps_answer(tmp_path):
    times = iter(
        [datetime(2026, 10, 26, 1, m, tzinfo=UTC) for m in (5, 6, 7, 8, 9, 10, 11, 12, 13, 14)]
    )
    c = make_client(tmp_path, clock=lambda: next(times))
    assert c.post("/api/v1/households", json={"dong_code": "4111156000"}).status_code == 201
    first = c.get("/api/v1/home").json()
    rec = first["recommendation"]["recommendation_id"]
    assert first["recommendation"]["action_code"] == "VENTILATE"
    body = {"response": "difficult", "reason": "cost_concern", "idempotency_key": f"{rec}:action"}
    assert c.post(f"/api/v1/recommendations/{rec}/actions", json=body).status_code == 201
    assert c.post(f"/api/v1/recommendations/{rec}/actions", json=body).status_code == 200
    again = c.get("/api/v1/home").json()
    assert again["recommendation"]["recommendation_id"] == rec
    assert again["my_responses"]["action"] == "difficult"


def test_demo_scenarios_change_guidance(tmp_path):
    c = make_client(tmp_path)
    c.post("/api/v1/households", json={"dong_code": "4111156000"})
    expected = {
        "ventilate_ok": "VENTILATE",
        "rain_block": "CLOSE_WINDOW",
        "dust_block": "CLOSE_WINDOW",
        "heat_alert": "USE_COOLING",
        "cold_alert": "USE_HEATING",
        "no_indoor": "CHECK_COMFORT",
    }
    for scenario, action in expected.items():
        assert c.put("/api/v1/demo/scenario", json={"scenario": scenario}).status_code == 200
        home = c.get("/api/v1/home").json()
        assert home["recommendation"]["action_code"] == action, scenario
        assert any(n["code"] == "DEMO_DATA" for n in home["notices"])
        if scenario == "no_indoor":
            assert home["indoor"] is None
