"""WP1 HTTP/database invariants. No external network is used."""

import logging
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from app.db.models import (
    ActionEvent,
    ComfortFeedback,
    EnvironmentSnapshotRow,
    Household,
    RecommendationRow,
)
from app.db.models import (
    Session as SessionRow,
)
from app.domain.enums import AIR_KEYS, WEATHER_KEYS, Mode
from app.domain.env import AirResult, EnvValue, WeatherResult
from app.main import create_app
from app.settings import Settings, SettingsError
from conftest import enter_code
from fastapi.testclient import TestClient
from sqlalchemy import func, select


class MissingProvider:
    def __init__(self, mode, now, air=False):
        self.mode, self.now, self.air = mode, now, air
        self.calls = 0

    async def get_current(self, region, now):
        self.calls += 1
        values = {
            key: EnvValue.missing(key, "", "test", self.mode, self.now)
            for key in (AIR_KEYS if self.air else WEATHER_KEYS)
        }
        if self.air:
            return AirResult(values=values, station=None)
        return WeatherResult(values=values, grid=None)


@pytest.fixture
def harness(tmp_path, monkeypatch):
    # Settings and fake providers never use developer credentials or real endpoints.
    for name in ("KMA_SERVICE_KEY", "AIRKOREA_SERVICE_KEY", "GGCLIMATE_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    registry = tmp_path / "regions.csv"
    registry.write_text(
        "dong_code,sido,sigungu,eupmyeondong,nx,ny,lon,lat\n"
        "4111156000,경기도,수원시,테스트동,60,127,127.0,37.0\n",
        encoding="utf-8",
    )
    now = [datetime(2026, 10, 26, 0, 0, tzinfo=UTC)]
    password = secrets.token_urlsafe(24)
    secret = secrets.token_urlsafe(32)
    apps = []

    def make(mode="live", **kwargs):
        settings = Settings(
            _env_file=None,
            APP_MODE=mode,
            SESSION_SECRET=secret,
            ADMIN_DEMO_PASSWORD=password,
            DATABASE_URL=f"sqlite:///{tmp_path / 'db.sqlite'}",
            REGION_CSV_PATH=registry,
            WEB_DIST_PATH=tmp_path / "dist",
            **kwargs,
        )
        weather = MissingProvider(Mode(mode), now[0])
        air = MissingProvider(Mode(mode), now[0], air=True)
        app = create_app(
            settings,
            deps_overrides={
                "weather_provider": weather,
                "air_provider": air,
                "clock": lambda: now[0],
            },
        )
        apps.append(app)
        return TestClient(app), app

    yield make, now, password
    for app in apps:
        app.state.engine.dispose()


def register(client, dong="4111156000"):
    if client.app.state.settings.app_mode == "live":
        enter_code(client)
    result = client.post("/api/v1/households", json={"dong_code": dong})
    assert result.status_code == 201, result.text
    return result.json()


def home(client):
    result = client.get("/api/v1/home")
    assert result.status_code == 200, result.text
    return result.json()


def summary(client, password):
    assert client.post("/api/v1/admin/session", json={"password": password}).status_code == 204
    result = client.get("/api/v1/admin/summary")
    assert result.status_code == 200, result.text
    return result.json()


@pytest.mark.parametrize("mode", [None, "wrong"])
def test_invalid_mode_aborts(monkeypatch, mode):
    monkeypatch.setattr(Settings, "model_config", {**Settings.model_config, "env_file": None})
    monkeypatch.setenv("SESSION_SECRET", secrets.token_urlsafe(32))
    if mode is None:
        monkeypatch.delenv("APP_MODE", raising=False)
    else:
        monkeypatch.setenv("APP_MODE", mode)
    with pytest.raises(SettingsError):
        create_app()


def test_household_persistence_unknown_and_validation(harness):
    make, now, _ = harness
    client, app = make()
    assert client.get("/api/v1/households/current").status_code == 401
    for body in ({"dong_code": "not-in-registry"}, {"has_cooling": "invalid"}):
        result = client.post("/api/v1/households", json=body)
        assert result.status_code == 422
        assert result.json()["error"]["code"] == "VALIDATION_ERROR"
    created = register(client)
    assert client.get("/api/v1/households/current").json() == created
    now[0] += timedelta(seconds=1)
    result = client.patch(
        "/api/v1/households/current", json={"dong_code": None, "has_cooling": "yes"}
    )
    assert result.status_code == 200
    assert client.get("/api/v1/households/current").json()["dong_code"] is None
    result = home(client)
    assert result["household"]["dong_code"] is None
    assert result["data_status"] == "insufficient"
    assert result["indoor"] is None
    assert all(v["value"] is None for v in result["outdoor"]["values"].values())
    assert app.state.weather_provider.calls == app.state.air_provider.calls == 0
    assert client.get("/api/v1/demo/scenarios").status_code == 404
    assert client.put("/api/v1/demo/scenario", json={"scenario": "heat_alert"}).status_code == 404


def hot_indoor(client):
    """집 안 30.5℃ 입력. [4단계] 안전 권고(advice)는 바깥 자료 없이 집 안 값만으로 나온다."""
    r = client.post("/api/v1/indoor-observations", json={"temperature_c": 30.5})
    assert r.status_code == 201, r.text


def test_idempotency_ownership_history_summary(harness):
    make, _, password = harness
    client, app = make()
    owner = register(client)
    recommendation = home(client)["recommendation"]
    rid = recommendation["recommendation_id"]
    assert recommendation["outcome"] == "hold"
    action = {"response": "difficult", "reason": "cost_concern", "idempotency_key": "action-key-1"}
    # D-042: 보류(hold)에는 실행 응답을 받지 않는다. 체감 응답은 받는다.
    assert client.post(f"/api/v1/recommendations/{rid}/actions", json=action).status_code == 409
    body = {"feeling": "hot", "recommendation_id": rid, "idempotency_key": "comfort-key-1"}
    assert client.post("/api/v1/comfort-feedback", json=body).status_code == 201
    assert client.post("/api/v1/comfort-feedback", json=body).json()["duplicate"] is True
    # Rules v0.1 (QA X1): 더워요 re-evaluates; the answered recommendation stays as it was.
    refreshed = home(client)
    assert refreshed["recommendation"]["recommendation_id"] != rid
    # 냉방기를 '있어요'로 답하지 않은 가구라 냉방 대신 더위 주의 안내다 (D-046).
    assert refreshed["recommendation"]["action_code"] == "HEAT_WARNING"
    assert refreshed["my_responses"]["action"] is None
    assert refreshed["my_responses"]["comfort"] == "hot"
    assert (
        home(client)["recommendation"]["recommendation_id"]
        == (refreshed["recommendation"]["recommendation_id"])
    )
    advice = refreshed["recommendation"]["recommendation_id"]
    path = f"/api/v1/recommendations/{advice}/actions"
    first = client.post(path, json=action)
    second = client.post(path, json=action)
    assert first.status_code == 201 and second.status_code == 200
    assert first.json()["action_event_id"] == second.json()["action_event_id"]
    assert second.json()["duplicate"] is True
    counts = summary(client, password)
    assert counts["action_count"] == counts["difficult_count"] == counts["comfort_count"] == 1
    assert counts["action_by_response"] == {"done": 0, "later": 0, "difficult": 1}
    with app.state.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ActionEvent)) == 1
        assert db.scalar(select(func.count()).select_from(ComfortFeedback)) == 1
    # A separate cookie jar cannot read or write the owner's recommendation.
    other = TestClient(app)
    register(other)
    assert (
        other.post(path, json={"response": "done", "idempotency_key": "other-key-1"}).status_code
        == 404
    )
    assert other.post("/api/v1/comfort-feedback", json=body).status_code == 404
    assert other.get("/api/v1/history").json()["items"] == []
    assert owner["id"] != other.get("/api/v1/households/current").json()["id"]
    assert TestClient(app).get("/api/v1/history").status_code == 401
    seen = []
    cursor = None
    while True:
        page = client.get(
            "/api/v1/history", params={"limit": 1, **({"cursor": cursor} if cursor else {})}
        ).json()
        seen += [item["id"] for item in page["items"]]
        cursor = page["next_cursor"]
        if not cursor:
            break
    # 보류 권고 + 체감, 냉방 권고 + 실행 응답 (D-042로 실행 응답이 새 권고로 옮겨 감)
    assert len(seen) == len(set(seen)) == 4
    assert other.get("/api/v1/history", params={"cursor": "tampered"}).status_code == 422


def test_snapshot_immutable_indoor_and_expiry(harness):
    make, now, _ = harness
    client, app = make()
    register(client)
    first = home(client)["recommendation"]
    with app.state.session_factory() as db:
        original = db.get(EnvironmentSnapshotRow, first["snapshot_id"]).values_json
    assert client.post("/api/v1/indoor-observations", json={"temperature_c": 24}).status_code == 201
    second = home(client)
    assert second["indoor"]["source"] == "manual"
    assert second["recommendation"]["recommendation_id"] != first["recommendation_id"]
    now[0] += timedelta(minutes=app.state.rules.stale_after_min.indoor_manual + 1)
    assert home(client)["indoor"]["quality"] == "stale"
    with app.state.session_factory() as db:
        row = db.get(RecommendationRow, first["recommendation_id"])
        assert row.snapshot_id == first["snapshot_id"]
        assert row.indoor_json is None
        assert db.get(EnvironmentSnapshotRow, first["snapshot_id"]).values_json == original


def test_mode_isolation_and_admin(harness):
    make, _, password = harness
    live, live_app = make()
    register(live)
    hot_indoor(live)  # D-042: 응답은 권고(advice)에만 받는다
    live_home = home(live)
    rid = live_home["recommendation"]["recommendation_id"]
    assert (
        live.post(
            f"/api/v1/recommendations/{rid}/actions",
            json={"response": "done", "idempotency_key": "live-action"},
        ).status_code
        == 201
    )
    demo, _ = make("demo")
    register(demo)
    home(demo)
    assert summary(live, password)["household_count"] == 1
    assert summary(live, password)["recommendation_count"] == 1
    assert summary(demo, password)["action_count"] == 0
    assert summary(demo, password)["recommendation_count"] == 1
    assert live.get("/api/v1/admin/summary").status_code == 200
    assert demo.post("/api/v1/admin/session", json={"password": "wrong"}).status_code == 401
    demo.cookies.set("onjip_session", live.cookies.get("onjip_session"))
    assert demo.get("/api/v1/households/current").status_code == 401
    live_app.state.settings.admin_demo_password = None
    assert live.post("/api/v1/admin/session", json={"password": password}).status_code == 401
    assert live.get("/api/v1/admin/summary").status_code == 401


def test_session_tampering_expiry_cookie_flags(harness):
    make, now, password = harness
    client, app = make(COOKIE_SECURE=False)
    enter_code(client)
    response = client.post("/api/v1/households", json={})
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    with app.state.session_factory() as db:
        session = db.scalar(select(SessionRow))
        session.expires_at = now[0] - timedelta(seconds=1)
        db.commit()
    assert client.get("/api/v1/households/current").status_code == 401
    client.cookies.set("onjip_session", "tampered")
    assert client.get("/api/v1/home").status_code == 401
    summary(client, password)
    now[0] += timedelta(seconds=app.state.settings.admin_session_ttl_s + 1)
    assert client.get("/api/v1/admin/summary").status_code == 401


def test_concurrent_duplicate(harness):
    make, _, _ = harness
    client, app = make()
    register(client)
    hot_indoor(client)  # D-042: 응답은 권고(advice)에만 받는다
    rid = home(client)["recommendation"]["recommendation_id"]
    cookie = client.cookies.get("onjip_session")

    def send(_):
        with TestClient(app) as worker:
            worker.cookies.set("onjip_session", cookie)
            return worker.post(
                f"/api/v1/recommendations/{rid}/actions",
                json={"response": "done", "idempotency_key": "concurrent-key"},
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, range(2)))
    assert sorted(result.status_code for result in results) == [200, 201]
    with app.state.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ActionEvent)) == 1


def test_key_redaction_and_spa(harness, caplog):
    make, _, _ = harness
    generated = secrets.token_urlsafe(32)
    client, app = make(KMA_SERVICE_KEY=generated)
    register(client)
    with caplog.at_level(logging.ERROR):
        try:
            raise RuntimeError(f"upstream?serviceKey={generated}&x=1")
        except RuntimeError:
            logging.getLogger("wp1").exception("GET /?serviceKey=%s&other=1", generated)
    assert generated not in caplog.text
    assert "[REDACTED]" in caplog.text
    assert generated not in client.get("/api/v1/home").text
    path = app.state.settings.web_dist_path
    path.mkdir()
    (path / "index.html").write_text("<html>on-jip</html>", encoding="utf-8")
    assert client.get("/home").text == "<html>on-jip</html>"
    missing = client.get("/api/v1/nonexistent")
    assert missing.status_code == 404 and missing.json()["error"]["code"] == "NOT_FOUND"


def test_demo_indoor_precedence_and_no_indoor(harness):
    make, now, _ = harness
    client, app = make("demo")
    household = register(client)
    initial = home(client)
    assert initial["indoor"]["source"] == "demo"
    now[0] += timedelta(seconds=1)
    client.post("/api/v1/indoor-observations", json={"temperature_c": 23})
    assert home(client)["indoor"]["source"] == "manual"
    now[0] += timedelta(seconds=1)
    with app.state.session_factory() as db:
        row = db.get(Household, household["id"])
        row.demo_scenario = "no_indoor"
        row.demo_scenario_set_at = now[0]
        row.updated_at = now[0]
        db.commit()
    assert home(client)["indoor"] is None
    assert "DEMO_DATA" in {n["code"] for n in initial["notices"]}


def test_actual_demo_providers_and_region_search(harness):
    make, _, _ = harness
    client, app = make("demo")
    app.state.weather_provider = app.state.air_provider = None
    register(client)
    result = home(client)
    assert result["data_status"] == "ok"
    assert result["recommendation"]["action_code"] == "VENTILATE"
    assert all(value["source"] == "demo" for value in result["outdoor"]["values"].values())
    regions = client.get("/api/v1/regions", params={"q": "테스트동"}).json()["items"]
    assert len(regions) == 1 and regions[0]["dong_code"] == "4111156000"


def test_openapi_paths_models_status_codes_unchanged():
    import json

    from app.main import build_contract_app
    from app.settings import REPO_ROOT

    expected = json.loads((REPO_ROOT / "docs/openapi_p0.json").read_text(encoding="utf-8"))
    actual = build_contract_app().openapi()
    assert actual["paths"].keys() == expected["paths"].keys()
    for path, methods in expected["paths"].items():
        for method, operation in methods.items():
            response = actual["paths"][path][method]
            assert response.get("parameters", []) == operation.get("parameters", [])
            assert response.get("requestBody") == operation.get("requestBody")
            assert response["responses"].keys() == operation["responses"].keys()
            for status, schema in operation["responses"].items():
                assert response["responses"][status].get("content") == schema.get("content")


def test_provider_error_and_call_log_redacted(harness):
    from app.db.models import ProviderCallLog
    from app.db.recorder import DatabaseCallRecorder
    from app.domain.env import ProviderError
    from app.main import redact_data
    from app.providers.base import ProviderCallRecord

    make, now, _ = harness
    generated = secrets.token_urlsafe(32)
    client, app = make(KMA_SERVICE_KEY=generated)
    weather = app.state.weather_provider
    original = weather.get_current

    async def with_error(region, current):
        result = await original(region, current)
        result.error = ProviderError(
            provider="kma",
            error_type="not_configured",
            result_msg=f"serviceKey={generated}",
            occurred_at=current,
        )
        return result

    weather.get_current = with_error
    register(client)
    response = client.get("/api/v1/home")
    assert response.status_code == 200
    assert generated not in response.text
    assert "PROVIDER_KEY_PENDING" in {n["code"] for n in response.json()["notices"]}
    recorder = DatabaseCallRecorder(app.state.session_factory, redact_data)
    recorder(
        ProviderCallRecord(
            provider="kma",
            operation="test",
            cache_key=generated,
            mode=Mode.LIVE,
            called_at=now[0],
            success=False,
        )
    )
    with app.state.session_factory() as db:
        log = db.scalar(select(ProviderCallLog))
        assert log.mode == "live" and log.cache_key == "[REDACTED]"
        snapshot = db.scalar(select(EnvironmentSnapshotRow))
        assert generated not in str(snapshot.errors_json)


def test_session_household_mode_and_revocation(harness):
    make, now, _ = harness
    client, app = make()
    household = register(client)
    with app.state.session_factory() as db:
        row = db.get(Household, household["id"])
        row.mode = "demo"
        db.commit()
    assert client.get("/api/v1/history").status_code == 401
    with app.state.session_factory() as db:
        row = db.get(Household, household["id"])
        row.mode = "live"
        db.scalar(select(SessionRow)).revoked_at = now[0]
        db.commit()
    assert client.get("/api/v1/history").status_code == 401
