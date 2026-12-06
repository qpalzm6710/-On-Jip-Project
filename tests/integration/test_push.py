"""Web Push 구독과 알림 tick (D-031). 푸시 서비스는 부르지 않는다(가짜 sender)."""

import json
import secrets
from datetime import UTC, datetime, timedelta

import pytest
from app.db.models import NotificationEvent, PushSubscription, RecommendationRow
from app.domain.enums import EnvKey, Mode
from app.main import create_app
from app.notify import SendResult
from app.routers.access import TICK_PATH
from app.settings import Settings
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_qa_fixes import DONG, WEATHER, FakeProvider, answer, home, indoor, register

ENDPOINT = "https://fcm.googleapis.com/fcm/send/"
KEYS = {"p256dh": "p" * 87, "auth": "a" * 22}


class Sender:
    """푸시 서비스 대신 받은 내용을 모은다."""

    def __init__(self):
        self.sent = []
        self.result = SendResult(ok=True)

    def __call__(self, subscription, payload):
        self.sent.append((subscription.endpoint, json.loads(payload)))
        return self.result


@pytest.fixture
def push(tmp_path, monkeypatch):
    for name in ("KMA_SERVICE_KEY", "AIRKOREA_SERVICE_KEY", "GGCLIMATE_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    registry = tmp_path / "regions.csv"
    registry.write_text(
        "dong_code,sido,sigungu,eupmyeondong,nx,ny,lon,lat\n"
        f"{DONG},경기도,수원시팔달구,행궁동,61,121,127.0147,37.2812\n",
        encoding="utf-8",
    )
    # 2026-08-03 03:00 UTC = 12:00 KST (방해 금지 시간이 아님)
    now = [datetime(2026, 8, 3, 3, 0, tzinfo=UTC)]
    sender = Sender()
    tick_secret = secrets.token_urlsafe(24)
    apps = []

    def make(mode="live", **extra):
        values = {
            "_env_file": None,
            "APP_MODE": mode,
            "SESSION_SECRET": secrets.token_urlsafe(32),
            "DATABASE_URL": f"sqlite:///{tmp_path / (mode + '.sqlite')}",
            "REGION_CSV_PATH": registry,
            "WEB_DIST_PATH": tmp_path / "dist",
            "VAPID_PUBLIC_KEY": "B" + "k" * 86,
            "VAPID_PRIVATE_KEY": secrets.token_urlsafe(32),
            "VAPID_SUBJECT": "mailto:team@example.invalid",
            "TICK_SECRET": tick_secret,
        }
        values.update(extra)
        settings = Settings(**{k: v for k, v in values.items() if v is not None})
        overrides = {"clock": lambda: now[0], "push_sender": sender}
        if mode == "live":
            overrides["weather_provider"] = FakeProvider(Mode.LIVE, now)
            overrides["air_provider"] = FakeProvider(Mode.LIVE, now, air=True)
        app = create_app(settings, deps_overrides=overrides)
        apps.append(app)
        return TestClient(app)

    yield make, now, sender, tick_secret
    for app in apps:
        app.state.engine.dispose()


def subscribe(client, name="device-1"):
    r = client.post("/api/v1/push/subscriptions", json={"endpoint": ENDPOINT + name, "keys": KEYS})
    assert r.status_code == 201, r.text
    return r.json()


def tick(client, secret):
    r = client.post(TICK_PATH, headers={"X-Tick-Secret": secret})
    assert r.status_code == 200, r.text
    return r.json()


def rows(client, model):
    with client.app.state.session_factory() as db:
        return db.scalars(select(model).order_by(model.created_at)).all()


def count(client, model):
    with client.app.state.session_factory() as db:
        return db.scalar(select(func.count()).select_from(model))


def advance(now, **delta):
    now[0] += timedelta(**delta)


# ---------- 구독 ----------


def test_config_reports_public_key_only(push):
    make, _, _, _ = push
    client = make()
    assert client.get("/api/v1/push/config").status_code == 401  # 세션 없이 조회 불가
    register(client)
    body = client.get("/api/v1/push/config").json()
    assert body == {
        "enabled": True,
        "public_key": client.app.state.settings.vapid_public_key,
        "subscription_count": 0,
        "daily_cap": 4,
        "quiet_enabled": True,
        "quiet_start": "22:30",
        "quiet_end": "07:00",
    }
    assert client.app.state.settings.vapid_private_key.get_secret_value() not in json.dumps(body)


@pytest.mark.parametrize("missing", ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"])
def test_push_is_off_unless_all_vapid_values_are_set(push, missing):
    make, _, sender, secret = push
    client = make(**{missing: None})
    register(client)
    config = client.get("/api/v1/push/config").json()
    assert (config["enabled"], config["public_key"]) == (False, None)
    r = client.post("/api/v1/push/subscriptions", json={"endpoint": ENDPOINT + "x", "keys": KEYS})
    assert r.status_code == 503
    assert client.post("/api/v1/push/test").status_code == 503
    assert tick(client, secret)["push_enabled"] is False
    assert sender.sent == []


def test_subscribe_requires_session_and_known_push_service(push):
    make, _, _, _ = push
    client = make()
    body = {"endpoint": ENDPOINT + "x", "keys": KEYS}
    assert client.post("/api/v1/push/subscriptions", json=body).status_code == 401
    register(client)
    for endpoint in (
        "https://169.254.169.254/latest/meta-data",
        "http://fcm.googleapis.com/fcm/send/x",
        "https://fcm.googleapis.com@internal.example/x",
    ):
        r = client.post("/api/v1/push/subscriptions", json={"endpoint": endpoint, "keys": KEYS})
        assert r.status_code == 422, endpoint
    assert count(client, PushSubscription) == 0


def test_subscribe_is_idempotent_and_keeps_newest_devices(push):
    make, now, _, _ = push
    client = make()
    register(client)
    assert subscribe(client) == {"subscribed": True, "subscription_count": 1}
    assert subscribe(client)["subscription_count"] == 1  # 같은 기기 재등록
    limit = client.app.state.notify_config.max_subscriptions_per_household
    for i in range(2, limit + 2):
        advance(now, minutes=1)
        assert subscribe(client, f"device-{i}")["subscription_count"] == min(i, limit)
    endpoints = {row.endpoint for row in rows(client, PushSubscription)}
    assert ENDPOINT + "device-1" not in endpoints  # 가장 오래된 기기가 빠진다
    assert ENDPOINT + f"device-{limit + 1}" in endpoints


def test_unsubscribe_only_touches_own_household(push):
    make, _, _, _ = push
    client = make()
    register(client)
    subscribe(client, "mine")
    other = TestClient(client.app)
    register(other)
    subscribe(other, "theirs")
    r = other.post("/api/v1/push/unsubscribe", json={"endpoint": ENDPOINT + "mine"})
    assert r.json() == {"subscribed": False, "subscription_count": 1}  # 남의 구독은 그대로
    assert count(client, PushSubscription) == 2
    r = client.post("/api/v1/push/unsubscribe", json={"endpoint": ENDPOINT + "mine"})
    assert r.json() == {"subscribed": False, "subscription_count": 0}
    assert [row.endpoint for row in rows(client, PushSubscription)] == [ENDPOINT + "theirs"]


def test_same_browser_moves_to_the_household_that_registers_it(push):
    make, _, _, _ = push
    client = make()
    register(client)
    subscribe(client, "shared")
    other = TestClient(client.app)
    register(other)
    subscribe(other, "shared")
    (row,) = rows(client, PushSubscription)
    assert client.get("/api/v1/push/config").json()["subscription_count"] == 0
    assert other.get("/api/v1/push/config").json()["subscription_count"] == 1
    assert row.endpoint == ENDPOINT + "shared"


def test_test_notification_goes_to_own_devices_without_recommendation(push):
    make, _, sender, _ = push
    client = make()
    register(client)
    subscribe(client)
    assert client.post("/api/v1/push/test").json() == {"delivered": 1}
    ((endpoint, payload),) = sender.sent
    assert endpoint == ENDPOINT + "device-1"
    assert payload["tag"] == "onjip-test" and "recommendation_id" not in payload


# ---------- tick 보호 ----------


def test_tick_needs_the_secret_and_hides_itself(push):
    make, _, _, secret = push
    client = make()
    assert client.post(TICK_PATH).status_code == 404
    assert client.post(TICK_PATH, headers={"X-Tick-Secret": secret + "x"}).status_code == 404
    assert tick(client, secret)["checked"] == 0
    closed = make("demo", TICK_SECRET=None)
    assert closed.post(TICK_PATH, headers={"X-Tick-Secret": ""}).status_code == 404
    assert closed.get(TICK_PATH, headers={"Authorization": "Bearer "}).status_code == 404
    assert TICK_PATH not in client.app.openapi()["paths"]


def test_vercel_cron_calls_tick_with_get_and_a_bearer_secret(push):
    """D-087: Vercel cron 은 GET 으로, CRON_SECRET 을 Authorization: Bearer 로 보낸다."""
    make, _, _, secret = push
    client = make()
    assert client.get(TICK_PATH).status_code == 404
    assert client.get(TICK_PATH, headers={"Authorization": f"Bearer {secret}x"}).status_code == 404
    assert client.get(TICK_PATH, headers={"Authorization": secret}).status_code == 404
    assert client.get(TICK_PATH, headers={"Authorization": "Bearer "}).status_code == 404
    r = client.get(TICK_PATH, headers={"Authorization": f"Bearer {secret}"})
    assert r.status_code == 200 and r.json()["checked"] == 0


def test_tick_passes_the_team_gate_but_nothing_else_does(push):
    make, _, _, secret = push
    client = make(LIVE_ACCESS_PASSWORD=secrets.token_urlsafe(16))
    assert client.get("/api/v1/meta").status_code == 401  # 게이트는 그대로
    assert client.post(TICK_PATH).status_code == 404  # 게이트는 지나지만 비밀값이 없다
    assert tick(client, secret)["checked"] == 0
    assert client.post(TICK_PATH + "/x", headers={"X-Tick-Secret": secret}).status_code == 401


# ---------- tick 판단 ----------


def test_first_tick_sets_baseline_and_stores_no_recommendation(push):
    make, _, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    assert count(client, RecommendationRow) == 0
    result = tick(client, secret)
    assert (result["checked"], result["sent"]) == (1, 0)
    assert result["outcomes"] == {"first_seen": 1}
    assert sender.sent == []
    # 앱을 열지 않은 가구에 '보여 준 적 없는 권고'가 쌓이지 않는다.
    assert count(client, RecommendationRow) == 0
    (event,) = rows(client, NotificationEvent)
    assert (event.kind, event.recommendation_id) == ("silent", None)
    assert ENDPOINT not in json.dumps(result)


def test_action_change_is_sent_once_and_recorded(push):
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    tick(client, secret)  # 기준점
    advance(now, minutes=15)
    indoor(client, 27.0)  # 실내 27℃, 바깥 17℃ → 환기
    result = tick(client, secret)
    assert result["outcomes"] == {"transition": 1} and result["sent"] == 1
    ((endpoint, payload),) = sender.sent
    (stored,) = rows(client, RecommendationRow)  # 알린 권고는 저장된다
    assert stored.action_code == "VENTILATE"
    assert payload["recommendation_id"] == stored.id
    assert (payload["title"], payload["body"]) == (stored.title, stored.message)
    assert payload["url"] == "/home"
    # 같은 행동이 이어지면 다시 보내지 않는다 (자료가 갱신돼도).
    for _ in range(3):
        advance(now, minutes=15)
        indoor(client, 27.0)
        assert tick(client, secret)["outcomes"] == {"same_action": 1}
    assert len(sender.sent) == 1
    # 앱에서 본 권고와 알림의 권고가 같다.
    assert home(client)["recommendation"]["action_code"] == "VENTILATE"
    events = rows(client, NotificationEvent)
    assert [(e.kind, e.action_code, e.delivered) for e in events][-1] == ("sent", "VENTILATE", 1)


def test_answered_recommendation_is_not_pushed(push):
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 27.0)
    answer(client, home(client)["recommendation"]["recommendation_id"])
    assert tick(client, secret)["outcomes"] == {"answered": 1}
    assert sender.sent == []
    advance(now, minutes=15)
    assert tick(client, secret)["outcomes"] == {"same_action": 1}


def test_quiet_hours_defer_until_morning(push, monkeypatch):
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    now[0] = datetime(2026, 8, 3, 14, 0, tzinfo=UTC)  # 23:00 KST
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"quiet_hours": 1}
    assert sender.sent == []
    assert count(client, RecommendationRow) == 0  # 보내지 않았으니 저장도 하지 않는다
    now[0] = datetime(2026, 8, 3, 22, 0, tzinfo=UTC)  # 다음 날 07:00 KST
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    assert len(sender.sent) == 1


def test_daily_cap_then_next_day(push, monkeypatch):
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    tick(client, secret)
    cap = client.app.state.notify_config.daily_cap
    rain = [0, 1]
    for i in range(cap + 1):
        # D-062: 같은 행동은 120분 안에 다시 알리지 않는다.
        # 61분마다 바꿔 같은 행동이 122분 만에 오게 한다.
        advance(now, minutes=61)
        monkeypatch.setitem(WEATHER, EnvKey.PTY, rain[i % 2])  # 환기 ↔ 창문 닫기
        indoor(client, 27.0)
        result = tick(client, secret)
    assert result["outcomes"] == {"daily_cap": 1}
    assert len(sender.sent) == cap
    now[0] = datetime(2026, 8, 3, 23, 0, tzinfo=UTC)  # 다음 날 08:00 KST
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    assert len(sender.sent) == cap + 1


def test_same_action_is_not_repeated_within_gap(push, monkeypatch):
    """D-062: 먼지·비가 오락가락해도 '열기 → 닫기 → 열기'를 30분마다 되풀이해 알리지 않는다."""
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    tick(client, secret)
    gap = client.app.state.notify_config.repeat_gap_min
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}  # 환기
    advance(now, minutes=15)
    monkeypatch.setitem(WEATHER, EnvKey.PTY, 1)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}  # 창문 닫기
    advance(now, minutes=15)
    monkeypatch.setitem(WEATHER, EnvKey.PTY, 0)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"repeat_gap": 1}  # 30분 전에 알린 환기
    assert len(sender.sent) == 2
    # 간격이 지난 뒤에도 여전히 환기할 때면 그때 알린다(기준점을 옮기지 않았다).
    advance(now, minutes=gap)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    assert [p["title"] for _, p in sender.sent][-1] == "창문을 열어 환기해 보세요"


def test_safety_goes_out_at_night_and_does_not_count_toward_cap(push):
    make, now, sender, secret = push
    client = make()
    register(client, has_cooling="yes")
    subscribe(client)
    now[0] = datetime(2026, 8, 3, 16, 0, tzinfo=UTC)  # 01:00 KST
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 31.0)  # 위험 임계선 이상
    result = tick(client, secret)
    assert result["outcomes"] == {"safety": 1} and result["sent"] == 1
    assert sender.sent[0][1]["title"] == "지금은 꼭 냉방을 켜 주세요"
    (event,) = [e for e in rows(client, NotificationEvent) if e.kind != "silent"]
    assert (event.kind, event.action_code) == ("safety", "USE_COOLING")
    advance(now, minutes=15)
    indoor(client, 31.5)  # 다시 입력해도 같은 경고를 반복하지 않는다
    assert tick(client, secret)["outcomes"] == {"same_action": 1}
    assert len(sender.sent) == 1


def test_gone_subscription_is_removed_and_failure_is_retried(push):
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 27.0)
    sender.result = SendResult(ok=False, status=500)  # 일시 오류: 구독은 남기고 다음에 다시
    assert tick(client, secret)["outcomes"] == {"send_failed": 1}
    assert count(client, PushSubscription) == 1
    advance(now, minutes=15)
    sender.result = SendResult(ok=True)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    advance(now, minutes=15)
    indoor(client, 31.0)
    sender.result = SendResult(ok=False, gone=True, status=410)  # 없어진 구독
    assert tick(client, secret)["outcomes"] == {"send_failed": 1}
    assert count(client, PushSubscription) == 0
    assert tick(client, secret)["checked"] == 0


def test_households_without_subscription_are_not_evaluated(push):
    make, _, sender, secret = push
    client = make()
    register(client)
    assert tick(client, secret) == {
        "checked": 0,
        "sent": 0,
        "remaining": 0,
        "outcomes": {},
        "notify_version": client.app.state.notify_config.notify_version,
    }
    assert count(client, RecommendationRow) == 0 and sender.sent == []


def test_time_budget_defers_and_rotates(push, monkeypatch):
    make, now, _, secret = push
    client = make()
    others = [TestClient(client.app) for _ in range(2)]
    for i, c in enumerate([client, *others]):
        register(c)
        subscribe(c, f"device-{i}")
    monkeypatch.setattr(client.app.state.notify_config, "tick_budget_s", 0.0)
    assert tick(client, secret) == {
        "checked": 0,
        "sent": 0,
        "remaining": 3,
        "outcomes": {},
        "notify_version": client.app.state.notify_config.notify_version,
    }
    monkeypatch.setattr(client.app.state.notify_config, "tick_budget_s", 30.0)
    assert tick(client, secret)["checked"] == 3
    assert all(row.checked_at is not None for row in rows(client, PushSubscription))


def test_demo_notifications_are_labelled(push):
    make, now, sender, secret = push
    client = make("demo")
    register(client)
    subscribe(client)
    tick(client, secret)
    advance(now, minutes=15)
    r = client.put("/api/v1/demo/scenario", json={"scenario": "heat_alert"})
    assert r.status_code == 200, r.text
    result = tick(client, secret)
    assert result["sent"] == 1, result
    assert sender.sent[0][1]["title"].startswith("[시연] ")


def test_migration_0008_matches_models_and_reverses(tmp_path, monkeypatch):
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
    tables = ("push_subscriptions", "notification_events")

    command.upgrade(config, "0007")
    assert not set(tables) & set(inspect(engine).get_table_names())
    command.upgrade(config, "head")
    for table in tables:
        migrated = {c["name"]: c["nullable"] for c in inspect(engine).get_columns(table)}
        model = {c.name: c.nullable for c in Base.metadata.tables[table].columns}
        assert migrated == model, table
    command.downgrade(config, "0007")
    assert not set(tables) & set(inspect(engine).get_table_names())
    engine.dispose()
