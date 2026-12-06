"""D-054: 저녁 예고 알림. 외부 호출 없음."""

from datetime import UTC, datetime

from app.db.models import NotificationEvent
from test_living_home import Forecast
from test_push import advance, push, rows, subscribe, tick  # noqa: F401
from test_qa_fixes import WEATHER, indoor, register

EVENING = datetime(2026, 8, 3, 12, 0, tzinfo=UTC)  # 21:00 KST, 예고 시간대(20:30~22:00) 안
NOON = datetime(2026, 8, 3, 3, 0, tzinfo=UTC)  # 12:00 KST


def start(push, forecast, at=EVENING):  # noqa: F811
    """알림을 켠 가구. 지금 바깥은 덥고(환기 불가), 예보는 주어진 값이다."""
    make, now, sender, secret = push
    now[0] = at
    sender.sent.clear()
    client = make()
    client.app.state.forecast_provider = forecast
    client.app.state.live_forecast = lambda: forecast
    register(client)
    subscribe(client)
    return client, now, sender, secret


def preview_pushes(sender):
    return [payload for _, payload in sender.sent if payload["tag"] == "onjip-preview"]


def previews(client):
    return [e for e in rows(client, NotificationEvent) if e.kind == "preview"]


def hot_now(monkeypatch):
    from app.domain.enums import EnvKey

    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 29.0)


def test_preview_is_sent_once_in_the_evening(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, now, sender, secret = start(push, Forecast(temp_c=23.0))
    result = tick(client, secret)
    assert result["outcomes"] == {"preview": 1} and result["sent"] == 1
    (payload,) = preview_pushes(sender)
    assert payload["title"] == "오늘 밤 창문 열기 좋은 시간이 와요"
    assert "23℃" in payload["body"] and "22시쯤" in payload["body"]  # 예보의 첫 시각과 기온
    assert payload["tag"] == "onjip-preview"
    assert len(previews(client)) == 1
    advance(now, minutes=15)
    assert "preview" not in tick(client, secret)["outcomes"]  # 하루 한 번
    assert len(preview_pushes(sender)) == 1


def test_no_preview_outside_the_window(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, _, sender, secret = start(push, Forecast(temp_c=23.0), at=NOON)
    assert "preview" not in tick(client, secret)["outcomes"]
    assert preview_pushes(sender) == []


def test_no_preview_when_the_night_stays_warm_wet_or_humid(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    for forecast in (
        Forecast(temp_c=25.0),  # 26 − 1.5 = 24.5℃ 보다 높다
        Forecast(temp_c=23.0, pty=1.0),
        Forecast(temp_c=23.0, humidity_pct=97.0),  # 이슬점 22.5℃ — 상한 22℃ 를 넘는다
        Forecast(temp_c=23.0, humidity_pct=None),  # 확인되지 않은 값으로는 성립시키지 않는다
    ):
        client, _, sender, secret = start(push, forecast)
        assert "preview" not in tick(client, secret)["outcomes"]
        assert preview_pushes(sender) == []


def test_threshold_follows_the_chosen_start_temperature(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, _, sender, secret = start(push, Forecast(temp_c=25.0))
    assert "preview" not in tick(client, secret)["outcomes"]
    client.patch("/api/v1/preferences", json={"vent_start_c": 27.0})  # 27 − 1.5 = 25.5℃
    assert tick(client, secret)["outcomes"] == {"preview": 1}
    assert len(preview_pushes(sender)) == 1


def test_no_preview_when_measured_indoor_is_already_cool(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, _, sender, secret = start(push, Forecast(temp_c=23.0))
    indoor(client, 24.0)
    assert "preview" not in tick(client, secret)["outcomes"]
    assert preview_pushes(sender) == []


def test_no_preview_when_recommendation_alerts_are_off(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, _, sender, secret = start(push, Forecast(temp_c=23.0))
    client.patch("/api/v1/preferences", json={"notify_recommendation": False})
    assert "preview" not in tick(client, secret)["outcomes"]
    assert preview_pushes(sender) == []


def test_preview_respects_household_quiet_hours(push, monkeypatch):  # noqa: F811
    hot_now(monkeypatch)
    client, _, sender, secret = start(push, Forecast(temp_c=23.0))
    client.patch("/api/v1/preferences", json={"quiet_start": "20:00", "quiet_end": "07:00"})
    assert tick(client, secret)["outcomes"] == {"preview_quiet_hours": 1}
    assert preview_pushes(sender) == [] and previews(client) == []


def test_cool_but_relatively_humid_night_still_gets_a_preview(push, monkeypatch):  # noqa: F811
    """D-058: 23℃·습도 85%는 상대습도는 높지만 이슬점이 20.3℃ 라 바깥 공기가 더 습하지 않다."""
    hot_now(monkeypatch)
    client, _, sender, secret = start(push, Forecast(temp_c=23.0, humidity_pct=85.0))
    assert tick(client, secret)["outcomes"] == {"preview": 1}
    assert len(preview_pushes(sender)) == 1


def test_no_preview_when_it_is_already_cool_outside(push, monkeypatch):  # noqa: F811
    """D-093: 겨울 저녁(지금 2℃, 예보 1℃). 바깥이 이미 기준 이하면 예고하지 않는다."""
    from app.domain.enums import EnvKey

    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 2.0)
    client, _, sender, secret = start(push, Forecast(temp_c=1.0))
    assert "preview" not in tick(client, secret)["outcomes"]
    assert preview_pushes(sender) == [] and previews(client) == []
