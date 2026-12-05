"""D-052: 가구별 알림·환기 설정, 체감 응답 기반 조정 제안. 외부 호출 없음."""

from datetime import UTC, datetime

from app.db.models import PreferenceEvent
from app.domain.enums import EnvKey
from test_push import advance, push, rows, subscribe, tick  # noqa: F401
from test_qa_fixes import WEATHER, answer, comfort, home, indoor, register

NIGHT = datetime(2026, 8, 3, 14, 0, tzinfo=UTC)  # 23:00 KST


def prefs(client):
    r = client.get("/api/v1/preferences")
    assert r.status_code == 200, r.text
    return r.json()


def patch(client, **body):
    return client.patch("/api/v1/preferences", json=body)


def answer_at(client, now, temp, feeling, *, minutes=61):
    """집 안 온도를 입력하고 그 안내에 체감을 남긴다."""
    advance(now, minutes=minutes)
    indoor(client, temp)
    comfort(client, home(client)["recommendation"]["recommendation_id"], feeling)


DAY = 24 * 60  # 다음 날 같은 시각으로 (한국 시간 12시대에서 시작하므로 날짜가 하루씩 넘어간다)


def answers_over_days(client, now, temps, feeling):
    """D-064: 응답을 하루에 하나씩, 서로 다른 날에 남긴다."""
    for temp in temps:
        answer_at(client, now, temp, feeling, minutes=DAY)


# ---------- 기본값과 검증 ----------


def test_defaults_come_from_config(push):  # noqa: F811
    make, *_ = push
    client = make()
    register(client)
    body = prefs(client)
    # F-013: 옷차림 알림은 다른 항목과 달리 기본이 꺼짐이다.
    assert body["notify"] == {
        "safety": True, "recommendation": True, "living": True, "outfit": False,
    }
    assert body["outfit_push"] == {"window_start": "07:30", "window_end": "09:00"}
    assert body["quiet"] == {
        "enabled": True, "start": "22:30", "end": "07:00", "is_default": True,
        "default_start": "22:30", "default_end": "07:00",
    }
    assert body["vent_start"] == {
        "value_c": 26.0,
        "recommended_c": 26.0,
        "is_default": True,
        "min_c": 25.0,
        "max_c": 27.0,
        "step_c": 0.5,
        "suggestion": None,
    }


def test_requires_household_session(push):  # noqa: F811
    make, *_ = push
    client = make()
    assert client.get("/api/v1/preferences").status_code == 401
    assert patch(client, notify_living=False).status_code == 401


def test_invalid_values_are_rejected(push):  # noqa: F811
    make, *_ = push
    client = make()
    register(client)
    for body in (
        {"vent_start_c": 24.5},  # 범위 밖
        {"vent_start_c": 28.0},  # 냉방 기준을 건드릴 수 없다
        {"vent_start_c": 25.3},  # 단위가 아님
        {"quiet_start": "25:00"},
        {"quiet_end": "7시"},
        {"notify_recommendation": None},
        {"notify_safety": False},  # 안전 알림은 끌 수 있는 항목이 아니다
        {"accept_suggestion": True},
    ):
        assert patch(client, **body).status_code == 422, body
    assert prefs(client)["vent_start"]["is_default"] is True


def test_changes_are_saved_logged_and_resettable(push):  # noqa: F811
    make, *_ = push
    client = make()
    register(client)
    body = patch(client, quiet_start="23:30", quiet_end="06:00", vent_start_c=25.5).json()
    assert body["quiet"] == {
        "enabled": True, "start": "23:30", "end": "06:00", "is_default": False,
        "default_start": "22:30", "default_end": "07:00",
    }
    assert (body["vent_start"]["value_c"], body["vent_start"]["is_default"]) == (25.5, False)
    events = rows(client, PreferenceEvent)
    assert {(e.field, e.old_value, e.new_value, e.source) for e in events} == {
        ("quiet_start", None, "23:30", "user"),
        ("quiet_end", None, "06:00", "user"),
        ("vent_start_c", None, "25.5", "user"),
    }
    patch(client, vent_start_c=25.5)  # 같은 값은 기록하지 않는다
    assert len(rows(client, PreferenceEvent)) == 3
    body = patch(client, quiet_start=None, quiet_end=None, vent_start_c=None).json()
    assert body["quiet"]["is_default"] is True and body["vent_start"]["value_c"] == 26.0


# ---------- 환기 시작 온도가 판단에 쓰이는지 ----------


def test_chosen_start_temperature_changes_the_advice(push):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client)
    indoor(client, 25.5)  # 바깥 17℃, 습도 60%
    assert home(client)["recommendation"]["action_code"] != "VENTILATE"  # 추천값 26℃ 미만
    advance(now, minutes=1)  # 설정은 권고를 본 뒤에 바꾼다
    assert patch(client, vent_start_c=25.0).status_code == 200
    assert home(client)["recommendation"]["action_code"] == "VENTILATE"
    advance(now, minutes=1)
    patch(client, vent_start_c=27.0)
    indoor(client, 26.5)
    assert home(client)["recommendation"]["action_code"] != "VENTILATE"


# ---------- 알림 설정 ----------


def test_recommendation_alerts_can_be_turned_off(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    patch(client, notify_recommendation=False)
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"pref_off": 1}
    assert sender.sent == []
    # 다시 켜도 꺼 둔 동안의 변화는 뒤늦게 알리지 않는다.
    patch(client, notify_recommendation=True)
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"same_action": 1}


def test_safety_alert_ignores_every_preference(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client, has_cooling="yes")
    subscribe(client)
    patch(client, notify_recommendation=False, notify_living=False)
    now[0] = NIGHT
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 31.0)  # [4단계]
    assert tick(client, secret)["outcomes"] == {"safety": 1}
    assert len(sender.sent) == 1


def test_quiet_hours_follow_the_household(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    now[0] = NIGHT  # 기본 방해 금지 시간(22:30~07:00) 안
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"quiet_hours": 1}
    patch(client, quiet_enabled=False)  # 밤에도 받겠다
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    assert len(sender.sent) == 1


def test_custom_quiet_window(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    patch(client, quiet_start="11:00", quiet_end="13:00")  # 지금은 12:00 KST
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"quiet_hours": 1}
    assert sender.sent == []


# ---------- 체감 응답 기반 조정 제안 ----------


def test_hot_answers_just_below_start_suggest_lowering(push):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client)
    answers_over_days(client, now, (25.2, 25.5, 25.8, 25.3), "hot")
    assert prefs(client)["vent_start"]["suggestion"] is None  # 4건: 아직 5건이 안 된다
    answer_at(client, now, 25.4, "ok")
    answer_at(client, now, 25.6, "hot")
    suggestion = prefs(client)["vent_start"]["suggestion"]
    assert suggestion == {
        "suggested_c": 25.5,
        "direction": "lower",
        "window_days": 14,
        "from_c": 25.0,
        "to_c": 26.0,
        "answers": 6,
        "matching": 5,
        "days": 4,
    }
    assert prefs(client)["vent_start"]["value_c"] == 26.0  # 제안만 한다. 저절로 바뀌지 않는다


def test_answers_piled_on_one_day_make_no_suggestion(push):  # noqa: F811
    """D-064: 유난히 더운 하루에 몰린 응답으로는 기준을 바꾸자고 하지 않는다."""
    make, now, *_ = push
    client = make()
    register(client)
    for temp in (25.1, 25.2, 25.3, 25.4, 25.5, 25.6):
        answer_at(client, now, temp, "hot", minutes=61)  # 12시~18시, 모두 같은 날
    assert prefs(client)["vent_start"]["suggestion"] is None
    answer_at(client, now, 25.7, "hot", minutes=DAY)  # 이틀째
    assert prefs(client)["vent_start"]["suggestion"] is None
    answer_at(client, now, 25.8, "hot", minutes=DAY)  # 사흘째부터 제안한다
    suggestion = prefs(client)["vent_start"]["suggestion"]
    assert (suggestion["direction"], suggestion["answers"], suggestion["days"]) == ("lower", 8, 3)


def test_share_below_seventy_percent_makes_no_suggestion(push):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client)
    answers_over_days(client, now, (25.2, 25.5, 25.8), "hot")
    answers_over_days(client, now, (25.3, 25.6), "ok")
    assert prefs(client)["vent_start"]["suggestion"] is None  # 5건 중 3건 = 60%
    answers_over_days(client, now, (25.4, 25.7), "hot")
    assert prefs(client)["vent_start"]["suggestion"]["matching"] == 5  # 7건 중 5건 = 71%


def test_accepting_records_the_basis(push):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client)
    answers_over_days(client, now, (25.2, 25.5, 25.8, 25.3, 25.6), "hot")
    assert (
        patch(client, vent_start_c=25.0, accept_suggestion=True).status_code == 409
    )  # 제안과 다름
    body = patch(client, vent_start_c=25.5, accept_suggestion=True)
    assert body.status_code == 200 and body.json()["vent_start"]["value_c"] == 25.5
    (event,) = rows(client, PreferenceEvent)
    assert (event.source, event.new_value) == ("suggestion", "25.5")
    assert event.basis_json["answers"] == 5 and event.basis_json["direction"] == "lower"
    assert event.basis_json["days"] == 5


def test_no_new_suggestion_right_after_accepting(push):  # noqa: F811
    """D-064: 제안은 14일에 한 번만. 수락한 뒤에도 그동안은 다시 제안하지 않는다."""
    make, now, *_ = push
    client = make()
    register(client)
    answers_over_days(client, now, (25.2, 25.5, 25.8, 25.3, 25.6), "hot")
    assert patch(client, vent_start_c=25.5, accept_suggestion=True).status_code == 200
    # 새 시작 온도(25.5℃) 바로 아래에서도 계속 덥다고 한다. 조건은 채웠지만 아직 제안하지 않는다.
    answers_over_days(client, now, (25.0, 25.1, 25.2, 25.3, 25.4), "hot")
    assert prefs(client)["vent_start"]["suggestion"] is None
    cooldown = client.app.state.rules.ventilate_choice.suggest_cooldown_days
    advance(now, days=cooldown - 5)
    answers_over_days(client, now, (25.0, 25.1, 25.2, 25.3, 25.4), "hot")
    suggestion = prefs(client)["vent_start"]["suggestion"]
    assert (suggestion["direction"], suggestion["suggested_c"]) == ("lower", 25.0)


def test_ok_answers_just_above_start_suggest_raising(push):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client)
    answers_over_days(client, now, (26.2, 26.5, 26.9, 26.3, 26.6), "ok")
    suggestion = prefs(client)["vent_start"]["suggestion"]
    assert (suggestion["direction"], suggestion["suggested_c"]) == ("raise", 26.5)


def test_cold_answers_while_cooling_are_left_out(push, monkeypatch):  # noqa: F811
    """D-064: 냉방 중에 남긴 '추워요'는 에어컨 때문일 수 있어 근거에서 뺀다."""
    make, now, *_ = push
    client = make()
    register(client, has_cooling="yes")
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 30.0)  # 바깥이 더 더워 환기 권고는 나오지 않는다
    for _ in range(2):
        advance(now, minutes=DAY)
        indoor(client, 28.5)
        recommendation = home(client)["recommendation"]
        assert recommendation["action_code"] == "USE_COOLING"
        answer(client, recommendation["recommendation_id"], "done")  # 냉방을 켰어요
        answer_at(client, now, 26.5, "cold", minutes=30)  # 30분 뒤 26.5℃에서 추워요
    answers_over_days(client, now, (26.2, 26.5, 26.8), "ok")
    # 26~27℃의 응답은 7건이 아니라 '괜찮아요' 3건뿐이다 → 5건이 안 돼 제안이 없다.
    # (냉방 중의 추워요 2건을 셌다면 5건 모두 같은 방향이라 올리자는 제안이 떴을 것이다.)
    assert prefs(client)["vent_start"]["suggestion"] is None
    answers_over_days(client, now, (26.3, 26.6), "ok")
    suggestion = prefs(client)["vent_start"]["suggestion"]
    assert (suggestion["direction"], suggestion["answers"]) == ("raise", 5)


def test_cold_answers_without_cooling_still_count(push, monkeypatch):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client, has_cooling="yes")
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 30.0)
    answers_over_days(client, now, (26.2, 26.5, 26.8, 26.3, 26.6), "cold")
    suggestion = prefs(client)["vent_start"]["suggestion"]
    assert (suggestion["direction"], suggestion["answers"]) == ("raise", 5)


def test_too_few_or_mixed_answers_make_no_suggestion(push):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client)
    answer_at(client, now, 25.5, "hot")
    answer_at(client, now, 25.6, "hot")
    assert prefs(client)["vent_start"]["suggestion"] is None  # 2건
    answer_at(client, now, 25.7, "ok")
    answer_at(client, now, 25.3, "ok")
    assert prefs(client)["vent_start"]["suggestion"] is None  # 4건 중 2건 = 50%


def test_no_suggestion_beyond_the_allowed_range(push):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client)
    patch(client, vent_start_c=25.0)
    answers_over_days(client, now, (24.2, 24.5, 24.8, 24.3, 24.6), "hot")
    assert prefs(client)["vent_start"]["suggestion"] is None  # 25℃ 아래로는 내리지 않는다


def test_dismissed_suggestion_stays_quiet_for_a_while(push):  # noqa: F811
    make, now, *_ = push
    client = make()
    register(client)
    answers_over_days(client, now, (25.2, 25.5, 25.8, 25.3, 25.6), "hot")
    assert client.post("/api/v1/preferences/vent-suggestion/dismiss").status_code == 204
    assert prefs(client)["vent_start"]["suggestion"] is None
    # 넘긴 제안도 근거와 함께 남는다(수락률을 보기 위해서다).
    (event,) = rows(client, PreferenceEvent)
    assert (event.field, event.new_value) == ("vent_suggestion", "dismissed")
    assert event.basis_json["direction"] == "lower"
    advance(now, days=8)
    answers_over_days(client, now, (25.2, 25.5, 25.8), "hot")
    assert prefs(client)["vent_start"]["suggestion"] is None  # 아직 14일이 안 됐다
    advance(now, days=4)
    answers_over_days(client, now, (25.2, 25.5), "hot")
    assert prefs(client)["vent_start"]["suggestion"] is not None


def test_suggestion_acceptance_rate_is_counted(push):  # noqa: F811
    from app.preferences import suggestion_stats

    make, now, *_ = push
    client = make()
    register(client)
    with client.app.state.session_factory() as db:
        assert suggestion_stats(db, "live")["acceptance_rate"] is None
    answers_over_days(client, now, (25.2, 25.5, 25.8, 25.3, 25.6), "hot")
    assert patch(client, vent_start_c=25.5, accept_suggestion=True).status_code == 200
    with client.app.state.session_factory() as db:
        assert suggestion_stats(db, "live") == {
            "accepted": 1,
            "dismissed": 0,
            "acceptance_rate": 1.0,
        }


def test_quiet_start_and_end_must_differ_while_on(push):  # noqa: F811
    """D-078: 시작=끝은 길이 0이라 알림을 막지 못한다. 켜져 있는 동안에는 받지 않는다."""
    make, *_ = push
    client = make()
    register(client)
    assert patch(client, quiet_start="07:00").status_code == 422  # 기본 끝(07:00)과 같아진다
    assert patch(client, quiet_start="09:00", quiet_end="09:00").status_code == 422
    assert prefs(client)["quiet"]["start"] == "22:30"  # 거절되면 아무것도 바뀌지 않는다
    # 꺼 두면 시각은 상관없고, 다시 켤 때 같은 시각이면 거절한다.
    off = patch(client, quiet_enabled=False, quiet_start="09:00", quiet_end="09:00")
    assert off.status_code == 200
    assert patch(client, quiet_enabled=True).status_code == 422
    assert patch(client, quiet_enabled=True, quiet_end="11:00").status_code == 200
    # 낮 시간도 고를 수 있다(자정을 넘지 않는 구간).
    assert prefs(client)["quiet"]["start"] == "09:00" and prefs(client)["quiet"]["end"] == "11:00"


def test_push_config_reports_the_household_quiet_hours(push):  # noqa: F811
    """D-078: 알림 켜기 안내문이 가구가 바꾼 방해 금지 시간을 보이도록 같은 값을 준다."""
    make, *_ = push
    client = make()
    register(client)
    patch(client, quiet_start="23:00", quiet_end="06:30")
    config = client.get("/api/v1/push/config").json()
    assert (config["quiet_enabled"], config["quiet_start"], config["quiet_end"]) == (
        True, "23:00", "06:30",
    )
    patch(client, quiet_enabled=False)
    assert client.get("/api/v1/push/config").json()["quiet_enabled"] is False
