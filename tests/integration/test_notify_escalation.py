"""D-095: 행동 코드가 같아도 안전 단계로 올라가면 예약 알림(tick)이 안전 알림을 보낸다.

[3단계] 냉방과 [4단계] 위험은 둘 다 USE_COOLING 이다(냉방기가 없는 집은 둘 다 HEAT_WARNING).
외부 호출 없음.
"""

import pytest
from app.db.models import NotificationEvent
from test_push import advance, push, rows, subscribe, tick  # noqa: F401
from test_qa_fixes import answer, home, register


def scene(client, scenario, *, open_app=True):
    r = client.put("/api/v1/demo/scenario", json={"scenario": scenario})
    assert r.status_code == 200, r.text
    return home(client) if open_app else None


def kinds(client):
    return [(e.kind, e.action_code, e.reason) for e in rows(client, NotificationEvent)]


@pytest.mark.parametrize(
    ("has_cooling", "action"), [("yes", "USE_COOLING"), ("no", "HEAT_WARNING")]
)
def test_step3_to_step4_sends_one_safety_alert(push, has_cooling, action):  # noqa: F811
    make, now, sender, secret = push
    client = make("demo")
    register(client, has_cooling=has_cooling)
    subscribe(client)
    assert tick(client, secret)["outcomes"] == {"first_seen": 1}  # 기준점: 환기
    advance(now, minutes=15)
    scene(client, "cooling_required", open_app=False)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    advance(now, minutes=15)
    scene(client, "heat_guardrail", open_app=False)
    result = tick(client, secret)
    assert result["outcomes"] == {"safety": 1} and result["sent"] == 1
    assert len(sender.sent) == 2
    assert "actions" not in sender.sent[-1][1]  # 안전 알림에는 체감 답 버튼이 없다
    assert kinds(client)[-2:] == [("sent", action, "transition"), ("safety", action, "safety")]
    # 같은 [4단계]가 이어지면 다시 보내지 않는다.
    advance(now, minutes=15)
    assert tick(client, secret)["outcomes"] == {"same_action": 1}
    assert len(sender.sent) == 2


def test_dropping_back_to_step3_and_rising_again_does_not_alert_twice(push):  # noqa: F811
    make, now, sender, secret = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    tick(client, secret)
    for scenario in ("cooling_required", "heat_guardrail"):
        advance(now, minutes=15)
        scene(client, scenario, open_app=False)
        tick(client, secret)
    assert [k for k, _, _ in kinds(client)][-1] == "safety"
    sent = len(sender.sent)
    # [3단계]로 내려갔다가 곧 다시 [4단계]: 기준점은 여전히 그 안전 알림이다.
    for scenario in ("cooling_required", "heat_guardrail"):
        advance(now, minutes=15)
        scene(client, scenario, open_app=False)
        assert tick(client, secret)["outcomes"] == {"same_action": 1}, scenario
    assert len(sender.sent) == sent


def test_step4_seen_in_the_app_when_alerts_were_turned_on_is_not_pushed(push):  # noqa: F811
    """알림을 막 켠 가구가 앱에서 이미 본 [4단계]는 다음 tick 에도 보내지 않는다."""
    make, now, sender, secret = push
    client = make("demo")
    register(client, has_cooling="yes")
    scene(client, "heat_guardrail")  # 앱에서 [4단계]를 보고 있다
    subscribe(client)
    assert tick(client, secret)["outcomes"] == {"first_seen": 1}
    advance(now, minutes=15)
    assert tick(client, secret)["outcomes"] == {"same_action": 1}
    assert sender.sent == []


def test_step4_answered_in_the_app_is_not_pushed_and_does_not_pile_up_rows(push):  # noqa: F811
    make, now, sender, secret = push
    client = make("demo")
    register(client, has_cooling="yes")
    subscribe(client)
    tick(client, secret)
    advance(now, minutes=15)
    scene(client, "cooling_required", open_app=False)
    tick(client, secret)
    advance(now, minutes=15)
    body = scene(client, "heat_guardrail")
    rec_id = body["recommendation"]["recommendation_id"]
    answer(client, rec_id)
    assert tick(client, secret)["outcomes"] == {"answered": 1}
    count = len(kinds(client))
    advance(now, minutes=15)
    assert tick(client, secret)["outcomes"] == {"same_action": 1}  # 기록이 tick 마다 쌓이지 않는다
    assert len(kinds(client)) == count and len(sender.sent) == 1
