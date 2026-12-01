"""D-063: 직접 잰 온도가 없는 집에 '온도계로 한 번 재 주세요'를 알린다. 외부 호출 없음.

추정으로는 냉방·위험을 판단하지 않는다(D-051). 추정이 '더울 수 있음'을 가리킬 때 재 달라고만 한다.
"""

from datetime import UTC, datetime

from app.db.models import NotificationEvent
from test_indoor_estimate_home import PROFILE, seed_history
from test_push import advance, push, rows, subscribe, tick  # noqa: F401
from test_qa_fixes import harness, home, indoor, register  # noqa: F401

AFTERNOON = datetime(2026, 8, 5, 6, 0, tzinfo=UTC)  # 한국 시간 8월 5일 15:00
EVENING = datetime(2026, 8, 5, 12, 20, tzinfo=UTC)  # 한국 시간 21:20 (요청 시간대 밖)


def measure_events(client):
    return [e for e in rows(client, NotificationEvent) if e.kind == "measure"]


def test_home_flags_measure_when_estimate_is_hot_and_no_reading(harness):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    now[0] = AFTERNOON
    register(client, **PROFILE)
    seed_history(app, now[0])
    thermal = home(client)["indoor_thermal"]
    assert thermal["current"] == "high" and thermal["measure_suggested"] is True
    # 냉방을 권하지는 않는다: 추정으로는 [3단계]·[4단계]를 판단하지 않는다.
    assert home(client)["recommendation"]["action_code"] not in ("USE_COOLING", "HEAT_WARNING")
    indoor(client, 27.0)  # 직접 재서 넣으면 신호가 꺼진다
    assert home(client)["indoor_thermal"]["measure_suggested"] is False


def test_home_does_not_flag_without_an_estimate(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("live")
    now[0] = AFTERNOON
    register(client, **PROFILE)  # 외기 이력이 없어 추정하지 못한다
    thermal = home(client)["indoor_thermal"]
    assert thermal["valid"] is False and thermal["measure_suggested"] is False


def test_measure_prompt_goes_out_once_a_day(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    now[0] = AFTERNOON
    register(client, **PROFILE)
    subscribe(client)
    seed_history(client.app, now[0])
    result = tick(client, secret)
    assert result["outcomes"] == {"measure": 1} and result["sent"] == 1
    ((_, payload),) = sender.sent
    assert payload["title"] == "집 안 온도를 한 번 재 주세요"
    assert payload["tag"] == "onjip-measure" and "actions" not in payload
    assert "℃" not in payload["body"]  # 추정 온도 숫자는 싣지 않는다
    assert "냉방을 켜" not in payload["body"]  # 추정으로 냉방을 권하지 않는다
    (event,) = measure_events(client)
    assert event.action_code == "MEASURE_PROMPT"
    advance(now, minutes=30)
    tick(client, secret)
    assert len(measure_events(client)) == 1  # 하루 한 번


def test_no_measure_prompt_after_entering_temperature_today(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    now[0] = AFTERNOON
    register(client, **PROFILE)
    subscribe(client)
    seed_history(client.app, now[0])
    indoor(client, 27.0)
    advance(now, hours=4)  # 입력이 오래돼 추정으로 돌아가도, 오늘 이미 넣은 집에는 다시 묻지 않는다
    seed_history(client.app, now[0])
    tick(client, secret)
    assert measure_events(client) == []


def test_no_measure_prompt_outside_window_or_when_alerts_off(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    now[0] = EVENING
    register(client, **PROFILE)
    subscribe(client)
    seed_history(client.app, now[0])
    tick(client, secret)
    assert measure_events(client) == []
    now[0] = datetime(2026, 8, 6, 6, 0, tzinfo=UTC)  # 다음 날 15:00
    seed_history(client.app, now[0])
    off = client.patch("/api/v1/preferences", json={"notify_recommendation": False})
    assert off.status_code == 200, off.text
    tick(client, secret)
    assert measure_events(client) == []
    on = client.patch("/api/v1/preferences", json={"notify_recommendation": True})
    assert on.status_code == 200
    advance(now, minutes=15)
    tick(client, secret)
    assert (
        len(measure_events(client)) == 1
    )  # 다시 켜면 나간다(위의 두 경우가 조건 때문에 막힌 것임을 확인)
