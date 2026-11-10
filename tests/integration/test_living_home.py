"""홈 응답의 생활 카드 (D-033). 외부 호출 없음."""

from datetime import UTC, datetime, timedelta

from app.domain.enums import EnvKey, Mode, Quality
from app.domain.env import ForecastHour, ForecastResult
from test_qa_fixes import WEATHER, harness, home, register  # noqa: F401


class Forecast:
    """주입용 예보: 지금부터 6시간, 주어진 값이 이어진다."""

    def __init__(self, **values):
        self.values = {"temp_c": 22.0, "humidity_pct": 60.0, "pty": 0.0, "wind_ms": 1.0, **values}

    async def get_forecast(self, region, now):
        issued = now.replace(minute=30, second=0, microsecond=0) - timedelta(hours=1)
        return ForecastResult(
            hours=[
                ForecastHour(valid_at=now.replace(minute=0) + timedelta(hours=i), **self.values)
                for i in range(1, 7)
            ],
            source="kma.getUltraSrtFcst",
            issued_at=issued,
            fetched_at=now,
            quality=Quality.VALID,
            mode=Mode.LIVE,
        )


def live(harness, forecast):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    app.state.forecast_provider = forecast  # 실황은 이미 주입돼 있다
    app.state.live_forecast = lambda: app.state.forecast_provider
    return client, now


def codes(body):
    return [c["code"] for c in body["living_cards"]]


def test_live_morning_shows_laundry_card_with_basis_and_version(harness):  # noqa: F811
    client, now = live(harness, Forecast())
    now[0] = datetime(2026, 8, 3, 0, 0, tzinfo=UTC)  # 09:00 KST
    register(client)
    body = home(client)
    (card,) = body["living_cards"]
    assert (card["code"], card["kind"]) == ("LAUNDRY_OK", "laundry")
    assert card["basis"][0].startswith("기상청 초단기예보 (")
    assert body["living_version"] == client.app.state.living_config.living_version
    # 4단계 권고는 생활 카드와 무관하게 그대로다.
    assert body["recommendation"]["rule_version"] == client.app.state.rules.rule_version


def test_rain_forecast_turns_laundry_into_hold_without_new_recommendation(harness):  # noqa: F811
    forecast = Forecast()
    client, now = live(harness, forecast)
    now[0] = datetime(2026, 8, 3, 0, 0, tzinfo=UTC)
    register(client)
    first = home(client)
    forecast.values["pty"] = 1.0
    second = home(client)
    assert codes(first) == ["LAUNDRY_OK"] and codes(second) == ["LAUNDRY_HOLD"]
    # 예보만 바뀌었으므로 권고는 새로 만들지 않는다.
    rec = "recommendation_id"
    assert first["recommendation"][rec] == second["recommendation"][rec]


def test_no_forecast_means_no_laundry_card_not_a_good_day(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("live")  # 예보 미주입 → 예보 없음
    now[0] = datetime(2026, 8, 3, 0, 0, tzinfo=UTC)
    register(client)
    assert home(client)["living_cards"] == []


def test_cards_disappear_at_heat_thresholds(harness, monkeypatch):  # noqa: F811
    client, now = live(harness, Forecast())
    now[0] = datetime(2026, 8, 3, 0, 0, tzinfo=UTC)
    register(client)
    hot = client.app.state.rules.cooling_required_indoor_c
    assert (
        client.post("/api/v1/indoor-observations", json={"temperature_c": hot - 1}).status_code
        == 201
    )
    assert codes(home(client)) == ["LAUNDRY_OK"]
    now[0] += timedelta(minutes=1)
    assert (
        client.post("/api/v1/indoor-observations", json={"temperature_c": hot}).status_code == 201
    )
    assert home(client)["living_cards"] == []
    now[0] += timedelta(minutes=1)
    assert client.post("/api/v1/indoor-observations", json={"temperature_c": 31}).status_code == 201
    body = home(client)
    assert (
        body["living_cards"] == []
        and "HEAT_RISK_GUARDRAIL" in body["recommendation"]["reason_codes"]
    )


def test_winter_condensation_card_never_recommends_heating(harness, monkeypatch):  # noqa: F811
    client, now = live(harness, Forecast(temp_c=-5.0))
    now[0] = datetime(2026, 1, 15, 12, 0, tzinfo=UTC)  # 21:00 KST
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, -5.0)
    register(client)
    body = {"temperature_c": 20, "humidity_pct": 60}
    assert client.post("/api/v1/indoor-observations", json=body).status_code == 201
    result = home(client)
    assert "CONDENSATION_VENT" in codes(result)
    text = " ".join(c["title"] + c["message"] for c in result["living_cards"])
    assert "난방" not in text
    assert result["recommendation"]["action_code"] != "USE_HEATING"


def test_demo_cards_are_labelled_as_demo_forecast(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("demo")
    now[0] = datetime(2026, 8, 3, 0, 0, tzinfo=UTC)
    register(client)
    r = client.put("/api/v1/demo/scenario", json={"scenario": "block_heat"})  # 집 안 27°, 바깥 31°
    assert r.status_code == 200, r.text
    cards = home(client)["living_cards"]
    assert cards and all(
        c["basis"][0].startswith("시연 예보") for c in cards if c["kind"] == "laundry"
    )
