"""D-090: 홈의 '이어서 할 행동'을 서버가 낸다. 저녁 예고 알림(D-054)과 같은 근거. 외부 호출 없음."""

from datetime import UTC, datetime

from app.domain.enums import EnvKey
from test_evening_preview import EVENING, NOON, hot_now, preview_pushes, start
from test_living_home import Forecast
from test_push import push, tick  # noqa: F401
from test_qa_fixes import WEATHER, home, indoor, register


def later(body):
    return [(i["action_code"], i["basis"], i["at"], i["temp_c"]) for i in body["timeline"][1:]]


def test_timeline_names_the_first_forecast_hour_good_for_ventilation(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)  # 바깥 29℃
    client, *_ = start(push, Forecast(temp_c=23.0), at=NOON)
    body = home(client)
    first, *rest = body["timeline"]
    assert first == {
        "at": None,
        "action_code": body["recommendation"]["action_code"],
        "basis": "now",
        "temp_c": None,
        "muggy": False,
    }
    # 12:00 KST 다음 예보 시각은 13:00 KST(04:00 UTC).
    # 기준은 환기 시작 26℃ − 여유 1.5℃ = 24.5℃ 이하.
    assert rest == [
        {
            "at": "2026-08-03T04:00:00Z",
            "action_code": "VENTILATE",
            "basis": "forecast_ventilation",
            "temp_c": 23.0,
            "muggy": False,
        }
    ]


def test_screen_and_evening_alert_name_the_same_hour(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, _, sender, secret = start(push, Forecast(temp_c=23.0), at=EVENING)
    (item,) = home(client)["timeline"][1:]
    assert tick(client, secret)["outcomes"] == {"preview": 1}
    (payload,) = preview_pushes(sender)
    hour_kst = (datetime.fromisoformat(item["at"]).astimezone(UTC).hour + 9) % 24
    assert f"{hour_kst}시쯤" in payload["body"] and f"{item['temp_c']:g}℃" in payload["body"]


def test_no_later_item_means_an_empty_timeline(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    # 밤에도 덥다 / 비가 온다 / 바깥 공기가 습하다 → 환기 좋은 시각이 없다.
    for forecast in (
        Forecast(temp_c=25.0),
        Forecast(temp_c=23.0, pty=1.0),
        Forecast(temp_c=23.0, humidity_pct=98.0),
    ):
        client, *_ = start(push, forecast, at=NOON)
        assert home(client)["timeline"] == []


def test_threshold_follows_the_chosen_start_temperature(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, *_ = start(push, Forecast(temp_c=25.0), at=NOON)
    assert home(client)["timeline"] == []
    r = client.patch("/api/v1/preferences", json={"vent_start_c": 27.0})  # 27 − 1.5 = 25.5℃
    assert r.status_code == 200, r.text
    assert later(home(client)) == [
        ("VENTILATE", "forecast_ventilation", "2026-08-03T04:00:00Z", 25.0)
    ]


def test_no_ventilation_item_when_measured_indoor_is_already_cool(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, *_ = start(push, Forecast(temp_c=23.0), at=NOON)
    indoor(client, 24.0)  # 환기 시작 온도(26℃)보다 낮다
    assert home(client)["timeline"] == []


def test_no_ventilation_item_while_ventilation_is_the_current_advice(push):  # noqa: F811
    client, *_ = start(push, Forecast(temp_c=15.0), at=NOON)  # 바깥 17℃
    indoor(client, 29.0)
    body = home(client)
    assert body["recommendation"]["action_code"] == "VENTILATE"
    assert body["timeline"] == []


def test_cooling_that_comes_with_closing_the_window_has_no_time(push, monkeypatch):  # noqa: F811
    make, now, _, _ = push
    now[0] = NOON
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 29.0)
    monkeypatch.setitem(WEATHER, EnvKey.PTY, 1.0)  # 비: 창문 닫기
    client = make()
    # 뒤에 선선해져도, 창문을 닫으라는 동안에는 환기를 미리 말하지 않는다.
    forecast = Forecast(temp_c=23.0)
    client.app.state.forecast_provider = forecast
    client.app.state.live_forecast = lambda: forecast
    register(client, has_cooling="yes")
    indoor(client, 29.0)
    body = home(client)
    rec = body["recommendation"]
    assert (rec["action_code"], rec["secondary_action"]) == ("CLOSE_WINDOW", "USE_COOLING")
    assert later(body) == [("USE_COOLING", "secondary_cooling", None, None)]


def test_missing_forecast_or_missing_data_never_invents_a_time(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    make, now, _, _ = push
    now[0] = NOON
    client = make()  # 예보 제공자를 주입하지 않았다
    register(client)
    assert home(client)["timeline"] == []
    client.app.state.air_provider.air_missing = True
    forecast = Forecast(temp_c=23.0)
    client.app.state.forecast_provider = forecast
    client.app.state.live_forecast = lambda: forecast
    body = home(client)
    assert body["recommendation"]["action_code"] == "HOLD_DATA_MISSING"
    assert body["timeline"] == []  # 예보가 선선해도 판단을 보류한 동안에는 내지 않는다


def test_no_ventilation_item_when_it_is_already_cool_outside(push, monkeypatch):  # noqa: F811
    """D-093: 겨울 낮(지금 2℃, 예보 1℃)에 '환기하기 좋은 때가 와요'를 내지 않는다."""
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 2.0)
    client, *_ = start(push, Forecast(temp_c=1.0), at=NOON)
    assert home(client)["timeline"] == []
    # 기준(26 − 1.5 = 24.5℃)과 같으면 이미 내려온 것이다. 그보다 높을 때만 예고한다.
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 24.5)
    client, *_ = start(push, Forecast(temp_c=1.0), at=NOON)
    assert home(client)["timeline"] == []
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 24.6)
    client, *_ = start(push, Forecast(temp_c=23.0), at=NOON)
    assert later(home(client)) == [
        ("VENTILATE", "forecast_ventilation", "2026-08-03T04:00:00Z", 23.0)
    ]
