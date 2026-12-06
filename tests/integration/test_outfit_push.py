"""F-013 (D-080): 아침 옷차림 알림. 외부 호출 없음."""

import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from app.db.models import NotificationEvent, PreferenceEvent
from app.domain.enums import Mode, Quality
from app.domain.env import ForecastResult
from app.notify import SendResult
from test_living_home import Forecast
from test_notify_engagement import household_id, rain, seed_ignored, streak
from test_push import advance, push, rows, subscribe, tick  # noqa: F401
from test_qa_fixes import indoor, register

MORNING = datetime(2026, 8, 2, 23, 0, tzinfo=UTC)  # 8월 3일 08:00 KST, 시간대(07:30~09:00) 안
TITLE = "오늘 옷차림 · 참고용"
# 지금 17℃(시험용 실황), 앞으로 6시간 22℃ → 재킷 단계, 일교차 5°
JACKET = "가장 쌀쌀할 때 17°예요. 겉옷을 챙기세요."


def start(push, forecast=None, at=MORNING, turn_on=True, **make_args):  # noqa: F811
    """알림을 켠 가구. 예보는 주어진 값이다(없으면 예보가 연결되지 않은 상태)."""
    make, now, sender, secret = push
    now[0] = at
    sender.sent.clear()
    client = make(**make_args)
    if forecast is not None:
        client.app.state.forecast_provider = forecast
        client.app.state.live_forecast = lambda: forecast
    register(client)
    subscribe(client)
    if turn_on:
        assert client.patch("/api/v1/preferences", json={"notify_outfit": True}).status_code == 200
    return client, now, sender, secret


def outfit_pushes(sender):
    return [payload for _, payload in sender.sent if payload["tag"] == "onjip-outfit"]


def outfit_events(client):
    return [e for e in rows(client, NotificationEvent) if e.kind == "outfit"]


def seed(client, kind, times, action="LAUNDRY_OK"):
    with client.app.state.session_factory() as db:
        for at in times:
            db.add(
                NotificationEvent(
                    id=str(uuid4()),
                    household_id=household_id(client),
                    mode="live",
                    recommendation_id=None,
                    action_code=action,
                    kind=kind,
                    reason=kind,
                    delivered=1,
                    notify_version="test",
                    created_at=at,
                )
            )
        db.commit()


# ---------- 설정 ----------


def test_off_by_default_and_listed_with_its_window(push):  # noqa: F811
    client, _, sender, secret = start(push, Forecast(), turn_on=False)
    body = client.get("/api/v1/preferences").json()
    assert body["notify"]["outfit"] is False
    assert body["outfit_push"] == {"window_start": "07:30", "window_end": "09:00"}
    assert "outfit" not in tick(client, secret)["outcomes"]  # 켜지 않은 가구에는 가지 않는다
    assert outfit_pushes(sender) == []


def test_turning_on_and_off_is_stored_on_the_server_and_recorded(push):  # noqa: F811
    client, _, _, _ = start(push, Forecast(), turn_on=False)
    on = client.patch("/api/v1/preferences", json={"notify_outfit": True})
    assert on.status_code == 200 and on.json()["notify"]["outfit"] is True
    assert client.get("/api/v1/preferences").json()["notify"]["outfit"] is True
    assert client.patch("/api/v1/preferences", json={"notify_outfit": None}).status_code == 422
    off = client.patch("/api/v1/preferences", json={"notify_outfit": False})
    assert off.json()["notify"]["outfit"] is False
    events = [e for e in rows(client, PreferenceEvent) if e.field == "notify_outfit"]
    assert [(e.old_value, e.new_value, e.source) for e in events] == [
        (None, "True", "user"),
        ("True", "False", "user"),
    ]
    # 다른 알림 설정은 그대로다.
    assert off.json()["notify"]["recommendation"] is True


def test_cannot_be_turned_on_when_the_service_has_it_disabled(push):  # noqa: F811
    client, _, sender, secret = start(push, Forecast(), turn_on=False)
    state = client.app.state
    state.notify_config = state.notify_config.model_copy(update={"outfit_push": None})
    assert client.get("/api/v1/preferences").json()["outfit_push"] is None
    assert client.patch("/api/v1/preferences", json={"notify_outfit": True}).status_code == 422
    assert client.patch("/api/v1/preferences", json={"notify_outfit": False}).status_code == 200


# ---------- 발송 ----------


def test_sent_once_in_the_morning_and_again_the_next_day(push):  # noqa: F811
    client, now, sender, secret = start(push, Forecast())
    result = tick(client, secret)
    assert result["outcomes"] == {"outfit": 1} and result["sent"] == 1
    (payload,) = outfit_pushes(sender)
    assert payload == {"title": TITLE, "body": JACKET, "url": "/outfit", "tag": "onjip-outfit"}
    (event,) = outfit_events(client)
    assert (event.action_code, event.reason, event.delivered) == ("OUTFIT", "outfit", 1)
    assert event.recommendation_id is None
    for _ in range(3):  # 같은 날에는 다시 보내지 않는다(멱등)
        advance(now, minutes=15)
        assert "outfit" not in tick(client, secret)["outcomes"]
    assert len(outfit_pushes(sender)) == 1
    advance(now, hours=23, minutes=30)  # 다음 날 08:15 KST
    assert tick(client, secret)["outcomes"] == {"outfit": 1}
    assert len(outfit_pushes(sender)) == 2


@pytest.mark.parametrize(
    "at",
    [
        datetime(2026, 8, 2, 22, 29, tzinfo=UTC),  # 07:29 KST
        datetime(2026, 8, 3, 0, 0, tzinfo=UTC),  # 09:00 KST (끝 시각은 포함하지 않는다)
        datetime(2026, 8, 3, 3, 0, tzinfo=UTC),  # 12:00 KST
    ],
)
def test_not_sent_outside_the_window(push, at):  # noqa: F811
    client, _, sender, secret = start(push, Forecast(), at=at)
    assert "outfit" not in tick(client, secret)["outcomes"]
    assert outfit_pushes(sender) == []


def test_sentence_follows_the_forecast(push):  # noqa: F811
    for forecast, body in (
        (Forecast(pty=1.0), "오늘은 비 소식이 있어요. 우산을 챙기고 길을 조심하세요."),
        (Forecast(pty=3.0), "오늘은 눈 소식이 있어요. 미끄러운 길을 조심하세요."),
        (
            Forecast(wind_ms=10.0),
            "오늘은 바람이 강하게 불어요. 체감 온도가 많이 낮을 수 있으니 겉옷을 챙기세요.",
        ),
        (Forecast(temp_c=3.0, wind_ms=5.0), "찬 바람 때문에 체감이 -1°예요. 패딩을 입으세요."),
        (
            Forecast(temp_c=29.0),
            "가장 쌀쌀할 때 17°예요. 겉옷을 챙기세요.",
        ),  # 지금(17℃)이 가장 쌀쌀하다
    ):
        client, _, sender, secret = start(push, forecast)
        tick(client, secret)
        (payload,) = outfit_pushes(sender)
        assert payload["body"] == body, forecast.values


class BadForecast:
    """실패했거나 오래된 예보."""

    def __init__(self, quality):
        self.quality = quality
        self.inner = Forecast()

    async def get_forecast(self, region, now):
        good = await self.inner.get_forecast(region, now)
        return ForecastResult(
            hours=good.hours if self.quality == Quality.STALE else [],
            source=good.source,
            issued_at=good.issued_at,
            fetched_at=now,
            quality=self.quality,
            mode=Mode.LIVE,
        )


def test_not_sent_without_a_fresh_forecast(push):  # noqa: F811
    for forecast in (None, BadForecast(Quality.MISSING), BadForecast(Quality.STALE)):
        client, now, sender, secret = start(push, forecast)
        assert "outfit" not in tick(client, secret)["outcomes"]
        assert outfit_pushes(sender) == [] and outfit_events(client) == []
    # 예보가 돌아오면 같은 아침에 보낸다(보내지 못한 것을 '보낸 것'으로 남기지 않았다).
    client.app.state.forecast_provider = Forecast()
    client.app.state.live_forecast = lambda: client.app.state.forecast_provider
    advance(now, minutes=15)
    assert tick(client, secret)["outcomes"] == {"outfit": 1}


def test_not_sent_when_too_few_forecast_hours_are_confirmed(push):  # noqa: F811
    client, _, sender, secret = start(push, Forecast(temp_c=None))
    assert "outfit" not in tick(client, secret)["outcomes"]
    assert outfit_pushes(sender) == []


def test_failed_delivery_is_retried_on_the_next_tick(push):  # noqa: F811
    client, now, sender, secret = start(push, Forecast())
    sender.result = SendResult(ok=False)
    assert tick(client, secret)["outcomes"] == {"outfit_send_failed": 1}
    assert outfit_events(client) == []
    sender.result = SendResult(ok=True)
    advance(now, minutes=15)
    assert tick(client, secret)["outcomes"] == {"outfit": 1}
    assert len(outfit_events(client)) == 1


# ---------- 다른 알림 규칙과의 관계 ----------


def test_waits_for_the_households_quiet_hours_to_end(push):  # noqa: F811
    client, now, sender, secret = start(push, Forecast())
    patch = {"quiet_start": "23:00", "quiet_end": "08:30"}
    assert client.patch("/api/v1/preferences", json=patch).status_code == 200
    assert "outfit" not in tick(client, secret)["outcomes"]  # 08:00 — 아직 방해 금지 시간
    assert outfit_pushes(sender) == []
    advance(now, minutes=30)  # 08:30
    assert tick(client, secret)["outcomes"] == {"outfit": 1}
    # 방해 금지가 시간대를 다 덮으면 그날은 가지 않는다.
    client, now, sender, secret = start(push, Forecast())
    client.patch("/api/v1/preferences", json={"quiet_start": "23:00", "quiet_end": "09:30"})
    for _ in range(8):
        assert "outfit" not in tick(client, secret)["outcomes"]
        advance(now, minutes=15)
    assert outfit_pushes(sender) == []


def test_safety_comes_first(push):  # noqa: F811
    # 새벽에 안전 알림이 나간 날에는 옷차림 알림을 보내지 않는다.
    client, now, sender, secret = start(
        push, Forecast(), at=datetime(2026, 8, 2, 16, 0, tzinfo=UTC)
    )  # 8월 3일 01:00 KST
    client.patch("/api/v1/households/current", json={"has_cooling": "yes"})
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 31.0)  # 위험 임계선 이상
    assert tick(client, secret)["outcomes"] == {"safety": 1}
    now[0] = MORNING
    assert "outfit" not in tick(client, secret)["outcomes"]
    assert outfit_pushes(sender) == []
    # 지금 위험 단계인 가구에도 보내지 않는다.
    client, now, sender, secret = start(push, Forecast())
    client.patch("/api/v1/households/current", json={"has_cooling": "yes"})
    indoor(client, 31.0)
    tick(client, secret)  # 기준점(첫 tick 은 권고를 보내지 않는다)
    assert outfit_pushes(sender) == []


def test_respects_the_daily_cap(push):  # noqa: F811
    client, now, sender, secret = start(push, Forecast())
    cap = client.app.state.notify_config.daily_cap
    seed(
        client, "living", [now[0] - timedelta(hours=h) for h in range(1, cap + 1)]
    )  # 오늘 0시 이후
    assert "outfit" not in tick(client, secret)["outcomes"]
    assert outfit_pushes(sender) == []


def test_counts_toward_the_daily_cap_of_other_alerts(push, monkeypatch):  # noqa: F811
    client, now, sender, secret = start(push, Forecast())
    state = client.app.state
    state.notify_config = state.notify_config.model_copy(update={"backoff": None})
    cap = state.notify_config.daily_cap
    tick(client, secret)  # 옷차림 1건 (+ 권고 기준점)
    assert len(outfit_pushes(sender)) == 1
    seed(client, "living", [now[0] - timedelta(minutes=m) for m in range(1, cap)])  # cap − 1 건
    advance(now, minutes=61)
    rain(monkeypatch, True)
    assert tick(client, secret)["outcomes"] == {"daily_cap": 1}


def test_is_outside_the_no_response_backoff(push, monkeypatch):  # noqa: F811
    """읽기만 하는 알림이다. 누르지 않아도 멈추지 않고, 권고 알림을 줄이지도 않는다."""
    client, now, sender, secret = start(push, Forecast())
    # 반응 없이 6건이 쌓여 일반 알림이 쉬는 중이어도(D-056) 옷차림 알림은 간다.
    seed_ignored(client, [now[0] - timedelta(hours=h) for h in (140, 120, 100, 80, 60, 20)])
    assert tick(client, secret)["outcomes"] == {"outfit": 1}
    assert streak(client)[0] == 6  # 옷차림 알림은 '반응 없는 알림'으로 세지 않는다
    # 줄어든 하루 상한(1건)을 옷차림 알림이 차지하지 않는다: 같은 날 권고 알림 1건은 나간다.
    client, now, sender, secret = start(push, Forecast())
    seed_ignored(client, [now[0] - timedelta(hours=h) for h in (40, 30, 20)])
    assert tick(client, secret)["outcomes"] == {"outfit": 1}
    advance(now, minutes=61)
    rain(monkeypatch, True)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    advance(now, minutes=61)
    rain(monkeypatch, False)
    tick(client, secret)
    advance(now, minutes=61)
    rain(monkeypatch, True)
    assert tick(client, secret)["outcomes"] == {"daily_cap": 1}  # 줄어든 상한은 그대로 지킨다


def test_recommendation_alert_wins_the_same_tick_and_outfit_follows(push, monkeypatch):  # noqa: F811
    client, now, sender, secret = start(push, Forecast(), at=MORNING - timedelta(hours=1))
    tick(client, secret)  # 07:00 기준점
    now[0] = MORNING
    rain(monkeypatch, True)
    assert tick(client, secret)["outcomes"] == {"transition": 1}  # 한 tick 에 알림 하나
    assert outfit_pushes(sender) == []
    advance(now, minutes=15)
    assert tick(client, secret)["outcomes"] == {"outfit": 1}
    assert outfit_pushes(sender)[0]["body"].startswith("오늘은 비 소식이 있어요.")


def test_demo_alert_is_labelled(push):  # noqa: F811
    client, _, sender, secret = start(push, mode="demo")  # 시연 장면의 예보를 그대로 쓴다
    result = tick(client, secret)
    assert result["outcomes"] == {"outfit": 1}, result
    (payload,) = outfit_pushes(sender)
    assert payload["title"] == "[시연] " + TITLE and payload["url"] == "/outfit"
    assert json.dumps(payload, ensure_ascii=False).count("특보") == 0


# ---------- 마이그레이션 ----------


def test_migration_0019_matches_models_and_reverses(tmp_path, monkeypatch):
    from alembic import command
    from alembic.config import Config
    from app.db.models import Base
    from sqlalchemy import create_engine, inspect

    url = f"sqlite:///{tmp_path / 'migrate.sqlite'}"
    monkeypatch.setenv("APP_MODE", "live")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SESSION_SECRET", "x" * 40)
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url)
    engine = create_engine(url)

    def columns():
        return {c["name"]: c["nullable"] for c in inspect(engine).get_columns("households")}

    command.upgrade(config, "0018")
    assert "notify_outfit" not in columns()
    command.upgrade(config, "head")
    assert columns() == {c.name: c.nullable for c in Base.metadata.tables["households"].columns}
    command.downgrade(config, "0018")
    assert "notify_outfit" not in columns()
    engine.dispose()
