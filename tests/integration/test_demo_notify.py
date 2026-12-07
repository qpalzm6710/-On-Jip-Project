"""D-094: 시연 장면을 바꾸면 알림을 기다리지 않고 바로 보낸다(demo 전용). 외부 호출 없음.

발표장에서 청중이 장면을 바꾼 뒤 몇 초 안에 알림을 받게 하려는 길이다. live 에는 없다.
"""

from datetime import UTC, datetime

from app.db.models import NotificationEvent, RecommendationRow
from test_push import advance, count, push, rows, subscribe, tick  # noqa: F401
from test_qa_fixes import home, register

NOTIFY = "/api/v1/demo/notify"
# 북향·중간층·최근 준공 구간: 밤 장면에서 추정 실내온도만으로는 환기를 권할 수 없는 집
HOME_B = dict(
    housing_type="apartment", floor=8, window_direction="N", built_era="E", is_top_floor="no"
)


def choose(client, scenario):
    r = client.put("/api/v1/demo/scenario", json={"scenario": scenario})
    assert r.status_code == 200, r.text
    return home(client)


def notify(client):
    r = client.post(NOTIFY)
    assert r.status_code == 200, r.text
    return r.json()


def test_live_has_no_instant_notify(push):  # noqa: F811
    make, _, sender, _ = push
    client = make("live")
    register(client)
    subscribe(client)
    assert client.post(NOTIFY).status_code == 404
    assert sender.sent == []


def test_requires_household_session(push):  # noqa: F811
    make, _, _, _ = push
    assert make("demo").post(NOTIFY).status_code == 401


def test_scene_change_is_pushed_at_once_with_the_recommendation_text(push):  # noqa: F811
    make, _, sender, _ = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    body = choose(client, "block_heat")
    stored = count(client, RecommendationRow)
    result = notify(client)
    recommendation = body["recommendation"]
    assert result == {
        "kind": "recommendation",
        "title": "[시연] " + recommendation["title"],
        "body": recommendation["message"],
        "delivered": 1,
        "already_sent": False,
    }
    ((_, payload),) = sender.sent
    assert payload["title"] == result["title"] and payload["body"] == result["body"]
    assert payload["recommendation_id"] == recommendation["recommendation_id"]
    assert payload["tag"] == "onjip-recommendation"
    (event,) = rows(client, NotificationEvent)
    assert (event.kind, event.action_code, event.reason) == ("sent", "BLOCK_HEAT", "demo_instant")
    assert event.recommendation_id == recommendation["recommendation_id"]
    # 화면이 방금 받은 권고를 그대로 알린다. 알리려고 권고를 새로 만들지 않는다.
    assert count(client, RecommendationRow) == stored


def test_same_guidance_is_not_pushed_twice(push):  # noqa: F811
    make, _, sender, _ = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    choose(client, "block_heat")
    first = notify(client)
    again = notify(client)
    assert again == {**first, "delivered": 0, "already_sent": True}
    assert len(sender.sent) == 1 and count(client, NotificationEvent) == 1


def test_each_step_of_the_summer_day_is_pushed_without_waiting(push):  # noqa: F811
    """알림을 막 켠 기기, 하루 상한, 반응 없을 때 줄이기, 되풀이 간격에 걸리지 않는다."""
    make, now, sender, _ = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    day = [
        ("ventilate_ok", "VENTILATE"),
        ("block_heat", "BLOCK_HEAT"),
        ("cooling_required", "USE_COOLING"),
        ("heat_guardrail", "USE_COOLING"),
        ("rain_block", "CLOSE_WINDOW"),
        ("estimate_night", "VENTILATE"),
        ("ventilate_ok", "VENTILATE"),  # 한 바퀴 돌아 다시 아침
    ]
    for scenario, action in day:
        advance(now, seconds=20)
        assert choose(client, scenario)["recommendation"]["action_code"] == action, scenario
        assert notify(client)["delivered"] == 1, scenario
    assert len(sender.sent) == len(day)
    kinds = [e.kind for e in rows(client, NotificationEvent)]
    assert kinds == ["sent", "sent", "sent", "safety", "sent", "sent", "sent"]


def test_danger_step_is_pushed_even_when_the_action_code_stays_the_same(push):  # noqa: F811
    """[3단계] 냉방 → [4단계] 위험은 행동 코드가 같다(USE_COOLING). 그래도 안전 알림으로 간다."""
    make, now, sender, _ = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    choose(client, "cooling_required")
    assert notify(client)["kind"] == "recommendation"
    advance(now, seconds=20)
    body = choose(client, "heat_guardrail")
    result = notify(client)
    assert result["kind"] == "safety" and result["delivered"] == 1
    assert result["title"] == "[시연] " + body["recommendation"]["title"]
    assert "actions" not in sender.sent[-1][1]  # 안전 알림에는 체감 답 버튼을 붙이지 않는다


def test_quiet_hours_do_not_hold_back_a_scene_the_person_just_chose(push):  # noqa: F811
    make, now, sender, _ = push
    client = make("demo")
    now[0] = datetime(2026, 12, 7, 15, 0, tzinfo=UTC)  # 한국 시간 12월 8일 00:00 (방해 금지 시간)
    register(client, has_cooling="yes")
    subscribe(client)
    choose(client, "block_heat")
    assert notify(client)["delivered"] == 1
    assert sender.sent[0][1]["title"].startswith("[시연] ")


def test_without_a_subscribed_device_the_text_is_returned_for_the_preview(push):  # noqa: F811
    make, _, sender, _ = push
    client = make("demo")
    register(client, has_cooling="yes")
    body = choose(client, "rain_block")
    result = notify(client)
    assert result["delivered"] == 0 and result["already_sent"] is False
    assert result["title"] == "[시연] " + body["recommendation"]["title"]
    assert result["body"] == body["recommendation"]["message"]
    # 보내지 않은 것은 기록으로 남기지 않는다.
    assert sender.sent == [] and count(client, NotificationEvent) == 0


def test_works_as_a_preview_when_push_keys_are_not_configured(push):  # noqa: F811
    make, _, sender, _ = push
    client = make("demo", VAPID_PRIVATE_KEY=None)
    register(client, has_cooling="yes")
    result = notify(client)  # 기본 장면(환기)
    assert result["kind"] == "recommendation" and result["delivered"] == 0
    assert result["title"] == "[시연] 창문을 열어 환기해 보세요"
    assert sender.sent == []


def test_household_that_turned_recommendation_alerts_off_gets_only_safety(push):  # noqa: F811
    make, now, sender, _ = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    r = client.patch("/api/v1/preferences", json={"notify_recommendation": False})
    assert r.status_code == 200, r.text
    choose(client, "block_heat")
    result = notify(client)
    assert result["kind"] == "recommendation" and result["delivered"] == 0
    assert sender.sent == []
    advance(now, seconds=20)
    choose(client, "heat_guardrail")
    assert notify(client)["delivered"] == 1  # 안전 알림은 끌 수 없다(D-052)


def test_night_step_asks_to_measure_when_the_estimate_cannot_advise(push):  # noqa: F811
    """추정으로 환기를 권할 수 없는 집의 밤 장면: 행동 알림 대신 '온도 재기 요청'이 간다."""
    make, now, sender, _ = push
    client = make("demo")
    register(client, has_cooling="yes", **HOME_B)
    subscribe(client)
    body = choose(client, "estimate_night")
    assert body["recommendation"]["action_code"] == "CHECK_COMFORT"
    assert body["indoor_thermal"]["measure_suggested"] is True
    result = notify(client)
    assert result["kind"] == "measure" and result["delivered"] == 1
    assert result["title"] == "[시연] 집 안 온도를 한 번 재 주세요"
    assert sender.sent[0][1]["tag"] == "onjip-measure"
    assert notify(client)["already_sent"] is True and len(sender.sent) == 1
    # 장면을 다시 고르면 다시 알린다.
    advance(now, seconds=20)
    choose(client, "ventilate_ok")
    notify(client)
    advance(now, seconds=20)
    choose(client, "estimate_night")
    assert notify(client)["delivered"] == 1
    assert [p["tag"] for _, p in sender.sent].count("onjip-measure") == 2


def test_nothing_to_notify_for_a_scene_without_an_actionable_recommendation(push):  # noqa: F811
    make, _, sender, _ = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    body = choose(client, "no_indoor")
    assert body["recommendation"]["action_code"] == "CHECK_COMFORT"
    assert notify(client) == {
        "kind": "none",
        "title": None,
        "body": None,
        "delivered": 0,
        "already_sent": False,
    }
    assert sender.sent == []


def test_scheduled_tick_does_not_repeat_what_was_pushed_at_once(push):  # noqa: F811
    make, now, sender, secret = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    choose(client, "block_heat")
    assert notify(client)["delivered"] == 1
    advance(now, minutes=15)
    result = tick(client, secret)
    assert result["sent"] == 0 and result["outcomes"] == {"same_action": 1}
    assert len(sender.sent) == 1


def test_works_the_same_when_the_demo_clock_is_pinned(push):  # noqa: F811
    """시연 시각을 고정한 서버(DEMO_NOW)는 시각이 흐르지 않는다. 그래도 장면마다 한 번씩 간다."""
    make, _, sender, _ = push  # 시각을 한 번도 옮기지 않는다
    client = make("demo")
    register(client, has_cooling="yes", **HOME_B)
    subscribe(client)
    day = ["ventilate_ok", "block_heat", "cooling_required", "heat_guardrail", "rain_block"]
    for scenario in [*day, "estimate_night", *day, "estimate_night"]:
        choose(client, scenario)
        assert notify(client)["delivered"] == 1, scenario
        assert notify(client)["already_sent"] is True, scenario
    assert len(sender.sent) == 12
    assert [p["tag"] for _, p in sender.sent].count("onjip-measure") == 2
