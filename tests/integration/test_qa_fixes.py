"""QA 2026-10-26 (docs/qa/2026-10-26-aside-final.md) HTTP regressions. No network."""

import secrets
from datetime import UTC, datetime, timedelta

import pytest
from app.db.models import Household, RecommendationRow
from app.domain.enums import AIR_KEYS, WEATHER_KEYS, EnvKey, Mode, Quality
from app.domain.env import AirResult, EnvValue, StationRef, WeatherResult
from app.main import create_app
from app.settings import Settings
from conftest import enter_code
from fastapi.testclient import TestClient
from sqlalchemy import func, select

DONG = "4111574000"
WEATHER = {EnvKey.TEMP_C: 17.0, EnvKey.HUMIDITY_PCT: 60, EnvKey.PTY: 0, EnvKey.WIND_MS: 1.0}
AIR = {EnvKey.PM10: 20, EnvKey.PM25: 10, EnvKey.PM10_GRADE: 1, EnvKey.PM25_GRADE: 1}


class FakeProvider:
    """Valid weather; air can be switched to missing (the live X1 situation)."""

    def __init__(self, mode, clock, air=False):
        self.mode, self.clock, self.air = mode, clock, air
        self.air_missing = False

    async def get_current(self, region, now):
        observed = now.replace(minute=0, second=0, microsecond=0)
        table = AIR if self.air else WEATHER
        values = {}
        for key in AIR_KEYS if self.air else WEATHER_KEYS:
            if self.air and self.air_missing:
                values[key] = EnvValue.missing(key, "", "airkorea.test", self.mode, observed)
            else:
                values[key] = EnvValue(
                    key=key,
                    value=table[key],
                    unit="test",
                    source="airkorea.test" if self.air else "kma.test",
                    observed_at=observed,
                    fetched_at=observed,
                    quality=Quality.VALID,
                    mode=self.mode,
                )
        if self.air:
            return AirResult(
                values=values,
                station=StationRef(
                    station_name="신풍동",
                    distance_km=0.8,
                    mapping_source="test",
                    coord_system="EPSG:5181",
                ),
            )
        return WeatherResult(values=values, grid=None)


@pytest.fixture
def harness(tmp_path, monkeypatch):
    for name in ("KMA_SERVICE_KEY", "AIRKOREA_SERVICE_KEY", "GGCLIMATE_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    registry = tmp_path / "regions.csv"
    registry.write_text(
        "dong_code,sido,sigungu,eupmyeondong,nx,ny,lon,lat\n"
        f"{DONG},경기도,수원시팔달구,행궁동,61,121,127.0147,37.2812\n"
        "4148025000,경기도,파주시,문산읍,56,133,126.7862,37.8502\n",  # D-083 수원 밖 동네
        encoding="utf-8",
    )
    now = [datetime(2026, 10, 26, 4, 0, tzinfo=UTC)]
    password = secrets.token_urlsafe(24)
    secret = secrets.token_urlsafe(32)
    apps = []

    def make(mode="live"):
        settings = Settings(
            _env_file=None,
            APP_MODE=mode,
            SESSION_SECRET=secret,
            ADMIN_DEMO_PASSWORD=password,
            DATABASE_URL=f"sqlite:///{tmp_path / 'db.sqlite'}",
            REGION_CSV_PATH=registry,
            WEB_DIST_PATH=tmp_path / "dist",
        )
        overrides = {"clock": lambda: now[0]}
        if mode == "live":
            overrides["weather_provider"] = FakeProvider(Mode.LIVE, now)
            overrides["air_provider"] = FakeProvider(Mode.LIVE, now, air=True)
        app = create_app(settings, deps_overrides=overrides)
        apps.append(app)
        return TestClient(app), app

    yield make, now, password
    for app in apps:
        app.state.engine.dispose()


def register(client, **profile):
    if client.app.state.settings.app_mode == "live":
        enter_code(client)
    r = client.post("/api/v1/households", json={"dong_code": DONG, **profile})
    assert r.status_code == 201, r.text
    return r.json()


def home(client):
    r = client.get("/api/v1/home")
    assert r.status_code == 200, r.text
    return r.json()


def comfort(client, rec_id, feeling):
    body = {
        "feeling": feeling,
        "recommendation_id": rec_id,
        "idempotency_key": f"{rec_id}:c:{feeling}",
    }
    assert client.post("/api/v1/comfort-feedback", json=body).status_code in (200, 201)


def indoor(client, temp, humidity=60.0):
    """온습도계 가구의 입력. D-036부터 창문 환기는 집 안 습도를 알 때만 권한다."""
    body = {"temperature_c": temp}
    if humidity is not None:
        body["humidity_pct"] = humidity
    assert client.post("/api/v1/indoor-observations", json=body).status_code == 201


def answer(client, rec_id, response="done", reason=None):
    body = {"response": response, "reason": reason, "idempotency_key": f"{rec_id}:a:{response}"}
    r = client.post(f"/api/v1/recommendations/{rec_id}/actions", json=body)
    assert r.status_code in (200, 201), r.text
    return r


# ---------- X1 ----------


def test_x1_hot_with_cooling_and_pm_missing_gives_cooling(harness):
    make, now, _ = harness
    client, app = make()
    app.state.air_provider.air_missing = True
    register(client, has_cooling="yes")
    # 27℃: [4단계] 위험 임계선(30℃) 아래라 체감 보조 규칙 경로를 본다.
    indoor(client, 27)
    held = home(client)["recommendation"]
    assert held["action_code"] == "HOLD_DATA_MISSING"
    assert held["outcome"] == "hold"
    assert "AIR_DATA_MISSING" in held["reason_codes"]
    comfort(client, held["recommendation_id"], "hot")
    rec = home(client)["recommendation"]
    assert rec["action_code"] == "USE_COOLING"
    assert rec["outcome"] == "advice"
    assert "덥다고 하셨어요. 냉방을 켜 보세요." in rec["message"]


def test_x1_cold_with_individual_heating(harness):
    make, _, _ = harness
    client, _ = make()
    register(client, heating_type="individual_gas")
    indoor(client, 12)
    first = home(client)
    comfort(client, first["recommendation"]["recommendation_id"], "cold")
    rec = home(client)
    assert rec["recommendation"]["action_code"] == "USE_HEATING"
    assert rec["my_responses"]["comfort"] == "cold"


def test_x1_comfort_without_effect_keeps_recommendation(harness):
    """딱 좋아요 on KEEP_SETTING does not create a new recommendation."""
    make, _, _ = harness
    client, _ = make()
    register(client)
    indoor(client, 17)
    first = home(client)["recommendation"]
    assert first["action_code"] == "KEEP_SETTING"
    comfort(client, first["recommendation_id"], "ok")
    assert home(client)["recommendation"]["recommendation_id"] == first["recommendation_id"]


# ---------- X4 / X5 ----------


def test_x4_scenario_switching_does_not_inflate_history(harness):
    make, now, password = harness
    client, app = make("demo")
    register(client)
    home(client)
    scenarios = ["rain_block", "dust_block", "heat_alert", "cold_alert", "ventilate_ok"]
    for scenario in scenarios:
        assert client.put("/api/v1/demo/scenario", json={"scenario": scenario}).status_code == 200
        now[0] += timedelta(minutes=1)
        rec = home(client)["recommendation"]
    answer(client, rec["recommendation_id"])
    items = client.get("/api/v1/history").json()["items"]
    assert [i["type"] for i in items].count("recommendation") == 1
    with app.state.session_factory() as db:
        statuses = db.scalars(select(RecommendationRow.status)).all()
        assert statuses.count("superseded") == 5  # kept, not deleted
        assert len(statuses) == 6


def test_x4_expired_unanswered_recommendation_is_shown(harness):
    make, now, _ = harness
    client, _ = make("demo")
    register(client)
    home(client)
    assert [i["type"] for i in client.get("/api/v1/history").json()["items"]] == []
    now[0] += timedelta(hours=2)
    items = client.get("/api/v1/history").json()["items"]
    assert [i["type"] for i in items] == ["recommendation"]


def test_x5_demo_scenario_defaults_to_ventilate_ok(harness):
    make, _, _ = harness
    client, _ = make("demo")
    register(client)
    assert client.get("/api/v1/demo/scenarios").json()["current"] == "ventilate_ok"
    assert home(client)["demo_scenario"] == "ventilate_ok"


def test_households_untouched(harness):
    make, _, _ = harness
    client, app = make()
    register(client)
    with app.state.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(Household)) == 1


# ---------- D2 ----------


def admin(client, password):
    assert client.post("/api/v1/admin/session", json={"password": password}).status_code == 204


def test_d2_requires_admin_session(harness):
    make, _, _ = harness
    client, _ = make()
    assert client.get("/api/v1/admin/recent-records").status_code == 401
    assert client.get("/api/v1/admin/summary").status_code == 401
    register(client)  # a household cookie is not an admin session
    assert client.get("/api/v1/admin/recent-records?limit=20").status_code == 401


def test_d2_today_boundary_rows_match_stats_and_filter(harness):
    make, now, password = harness
    client, _ = make()
    # 23:59 KST on 10-26 = 14:59 UTC: yesterday's activity from the 00:01 viewpoint.
    now[0] = datetime(2026, 10, 26, 14, 59, tzinfo=UTC)
    register(client)
    indoor(client, 28.5, None)  # D-042: 응답은 권고(advice)에만 받는다
    late = home(client)["recommendation"]["recommendation_id"]
    answer(client, late, "done")
    now[0] = datetime(2026, 10, 26, 15, 1, tzinfo=UTC)  # 00:01 KST on 10-27
    a, b = TestClient(client.app), TestClient(client.app)
    register(a)
    now[0] += timedelta(seconds=30)
    register(b)
    indoor(a, 28.5, None)  # D-042: 응답은 권고(advice)에만 받는다
    ra = home(a)["recommendation"]["recommendation_id"]
    rb = home(b)["recommendation"]["recommendation_id"]
    answer(a, ra, "difficult", "cost_concern")
    comfort(b, rb, "cold")
    admin(client, password)
    s = client.get("/api/v1/admin/summary").json()
    today = s["today"]
    assert today["start"].startswith("2026-10-26T15:00:00")
    assert today["household_count"] == 2  # the 23:59 household is not counted today
    assert today["action_count"] == 1 and today["difficult_count"] == 1
    assert today["difficult_by_reason"]["cost_concern"] == 1
    assert today["comfort_by_feeling"]["cold"] == 1
    assert s["action_count"] == 2 and s["household_count"] == 3  # cumulative
    assert today["households_by_dong"] == [{"label": "행궁동", "count": 2}]
    rows = client.get("/api/v1/admin/recent-records?limit=20").json()["items"]
    assert len(rows) == today["household_count"]
    assert sum(r["response"] == "difficult" for r in rows) == today["difficult_count"]
    assert {r["household"] for r in rows} == {"H-02", "H-03"}
    by_id = {r["household"]: r for r in rows}
    assert by_id["H-02"]["reason"] == "cost_concern" and by_id["H-02"]["dong_label"] == "행궁동"
    assert by_id["H-03"]["response"] is None and by_id["H-03"]["feeling"] == "cold"
    assert rows == sorted(rows, key=lambda r: r["occurred_at"], reverse=True)
    for row in rows:
        assert set(row) == {
            "household",
            "dong_label",
            "action_code",
            "response",
            "reason",
            "feeling",
            "occurred_at",
        }  # no name, contact, address, session or real id
    only = client.get("/api/v1/admin/recent-records?only_difficult=true").json()["items"]
    assert [r["household"] for r in only] == ["H-02"]


def test_d2_live_and_demo_do_not_mix(harness):
    make, _, password = harness
    live, _ = make("live")
    demo, _ = make("demo")
    register(live)
    indoor(live, 28.5, None)  # D-042: 응답은 권고(advice)에만 받는다
    rid = home(live)["recommendation"]["recommendation_id"]
    answer(live, rid, "difficult", "window_hard")
    register(demo)
    home(demo)
    admin(demo, password)
    rows = demo.get("/api/v1/admin/recent-records").json()
    assert rows["mode"] == "demo"
    assert [r["response"] for r in rows["items"]] == [None]
    summary = demo.get("/api/v1/admin/summary").json()
    assert summary["today"]["difficult_count"] == 0 and summary["household_count"] == 1
    admin(live, password)
    assert live.get("/api/v1/admin/summary").json()["today"]["difficult_count"] == 1


def test_x4_admin_recommendation_count_excludes_superseded(harness):
    make, now, password = harness
    client, _ = make("demo")
    register(client)
    home(client)
    for scenario in ["rain_block", "dust_block", "heat_alert", "cold_alert", "ventilate_ok"]:
        client.put("/api/v1/demo/scenario", json={"scenario": scenario})
        now[0] += timedelta(minutes=1)
        rec = home(client)["recommendation"]
    answer(client, rec["recommendation_id"])
    admin(client, password)
    s = client.get("/api/v1/admin/summary").json()
    assert s["recommendation_count"] == s["today"]["recommendation_count"] == 1


# ---------- X2 ----------


def test_x2_new_registration_keeps_previous_household_records(harness):
    from app.db.models import ActionEvent

    make, _, _ = harness
    client, app = make()
    first = register(client)
    indoor(client, 28.5, None)  # D-042: 응답은 권고(advice)에만 받는다
    rid = home(client)["recommendation"]["recommendation_id"]
    answer(client, rid, "done")
    assert client.get("/api/v1/households/current").json()["id"] == first["id"]
    second = register(client)  # confirmed "새로 등록" from the settings menu
    assert second["id"] != first["id"]
    assert client.get("/api/v1/households/current").json()["id"] == second["id"]
    assert client.get("/api/v1/history").json()["items"] == []
    with app.state.session_factory() as db:
        assert db.get(Household, first["id"]) is not None
        kept = db.scalars(select(ActionEvent).where(ActionEvent.household_id == first["id"]))
        assert len(kept.all()) == 1
