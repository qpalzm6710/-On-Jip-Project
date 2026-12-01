"""D-056: 권고 알림의 체감 답 버튼, 반응이 없을 때 알림 줄이기. 외부 호출 없음."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from app import notify
from app.db.models import Household, NotificationEvent
from app.domain.enums import EnvKey
from app.routers.push import _ignored_streak
from test_push import advance, push, subscribe, tick  # noqa: F401
from test_qa_fixes import WEATHER, comfort, home, indoor, register


def household_id(client):
    return client.get("/api/v1/households/current").json()["id"]


def seed_ignored(client, times):
    """반응 없이 지나간 일반 알림 기록을 넣는다."""
    with client.app.state.session_factory() as db:
        for at in times:
            db.add(
                NotificationEvent(
                    id=str(uuid4()),
                    household_id=household_id(client),
                    mode="live",
                    recommendation_id=None,
                    action_code="LAUNDRY_OK",
                    kind="living",
                    reason="living",
                    delivered=1,
                    notify_version="test",
                    created_at=at,
                )
            )
        db.commit()


def streak(client):
    with client.app.state.session_factory() as db:
        return _ignored_streak(db, db.get(Household, household_id(client)))


def rain(monkeypatch, on):
    """비가 오면 창문 닫기 권고가 된다. 집 안 온도 입력(=반응) 없이 행동을 바꾸는 방법이다."""
    monkeypatch.setitem(WEATHER, EnvKey.PTY, 1 if on else 0)


# ---------- 체감 답 버튼 ----------


def test_recommendation_alert_carries_feeling_buttons(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    ((_, payload),) = sender.sent
    # D-062: 크롬이 보여 주는 두 개만 싣는다. 이름은 화면의 체감 탭과 같다.
    assert payload["actions"] == [
        {"action": "hot", "title": "더워요"},
        {"action": "ok", "title": "좋아요"},
    ]
    # 버튼이 보내는 요청과 같은 모양으로 저장하면 그 권고에 체감이 한 번만 기록된다.
    recommendation_id = payload["recommendation_id"]
    body = {
        "feeling": "hot",
        "recommendation_id": recommendation_id,
        "idempotency_key": f"{recommendation_id}:comfort:hot",
    }
    assert client.post("/api/v1/comfort-feedback", json=body).status_code == 201
    assert client.post("/api/v1/comfort-feedback", json=body).status_code == 200


def test_no_buttons_after_answering_today(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    tick(client, secret)
    indoor(client, 24.0)
    comfort(client, home(client)["recommendation"]["recommendation_id"], "ok")
    advance(now, minutes=61)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    assert "actions" not in sender.sent[-1][1]


def test_safety_alert_has_no_buttons(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client, has_cooling="yes")
    subscribe(client)
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 31.0)
    assert tick(client, secret)["outcomes"] == {"safety": 1}
    assert "actions" not in sender.sent[-1][1]


def test_feedback_buttons_can_be_switched_off():
    recommendation = SimpleNamespace(title="t", message="m", id="r1")
    assert "actions" not in notify.build_payload(recommendation)
    assert '"actions"' in notify.build_payload(recommendation, ask_feeling=True)


# ---------- 반응 없이 쌓인 알림 세기 ----------


def test_streak_counts_only_alerts_after_the_last_response(push):  # noqa: F811
    make, now, _, _ = push
    client = make()
    register(client)
    assert streak(client) == (0, None)  # 가입은 반응이 아니고, 보낸 알림도 없다
    seed_ignored(client, [now[0] - timedelta(hours=h) for h in (30, 20, 10, 1)])
    count, last = streak(client)
    assert count == 4 and last == now[0] - timedelta(hours=1)
    advance(now, minutes=5)
    indoor(client, 25.0)  # 집 안 온도 입력은 반응이다
    assert streak(client) == (0, None)
    seed_ignored(client, [now[0] + timedelta(minutes=1)])
    assert streak(client)[0] == 1


def test_backoff_rules():
    rules = notify.Backoff(
        enabled=True, reduce_after=3, reduced_daily_cap=1, pause_after=6, pause_gap_h=48
    )
    now = datetime(2026, 8, 3, 3, 0, tzinfo=UTC)
    assert [rules.daily_cap(n, 2) for n in (0, 2, 3, 9)] == [2, 2, 1, 1]
    assert rules.hold(5, now - timedelta(hours=1), now) is False
    assert rules.hold(6, now - timedelta(hours=47), now) is True
    assert rules.hold(6, now - timedelta(hours=48), now) is False
    assert rules.hold(6, None, now) is False
    off = rules.model_copy(update={"enabled": False})
    assert off.daily_cap(9, 2) == 2 and off.hold(9, now, now) is False


# ---------- tick 에 적용 ----------


def test_three_ignored_alerts_lower_todays_cap_to_one(push, monkeypatch):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    seed_ignored(client, [now[0] - timedelta(hours=h) for h in (40, 30, 20)])  # 어제까지 3건
    tick(client, secret)  # 기준점
    advance(now, minutes=15)
    rain(monkeypatch, True)
    assert tick(client, secret)["outcomes"] == {"transition": 1}  # 오늘 1건째는 나간다
    advance(now, minutes=61)  # 새 관측 시각이 되어야 권고가 다시 만들어진다
    rain(monkeypatch, False)
    tick(client, secret)
    advance(now, minutes=61)
    rain(monkeypatch, True)
    # 원래 상한은 4지만, 반응 없이 4건이 쌓여 1로 내려가 있다.
    assert client.app.state.notify_config.daily_cap == 4
    assert tick(client, secret)["outcomes"] == {"daily_cap": 1}
    assert len(sender.sent) == 1


def test_six_ignored_alerts_pause_then_resume(push, monkeypatch):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    seed_ignored(client, [now[0] - timedelta(hours=h) for h in (140, 120, 100, 80, 60, 20)])
    tick(client, secret)
    advance(now, minutes=15)
    rain(monkeypatch, True)
    assert tick(client, secret)["outcomes"] == {"backoff": 1}  # 마지막 알림 뒤 48시간이 안 됐다
    assert sender.sent == []
    advance(now, hours=30)  # 마지막 알림 뒤 50시간
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    assert len(sender.sent) == 1


def test_a_response_ends_the_pause(push, monkeypatch):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    seed_ignored(client, [now[0] - timedelta(hours=h) for h in (140, 120, 100, 80, 60, 20)])
    tick(client, secret)
    advance(now, minutes=15)
    rain(monkeypatch, True)
    assert tick(client, secret)["outcomes"] == {"backoff": 1}
    comfort(client, home(client)["recommendation"]["recommendation_id"], "ok")  # 반응
    assert streak(client)[0] == 0
    rain(monkeypatch, False)
    advance(now, minutes=15)
    tick(client, secret)
    rain(monkeypatch, True)
    advance(now, minutes=61)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    assert len(sender.sent) == 1


def test_safety_alert_is_never_held_back():
    config = notify.load_notify_config(
        __import__("pathlib").Path(__file__).resolve().parents[2] / "config" / "notify_v1.yaml"
    )
    recommendation = SimpleNamespace(
        action_code="USE_COOLING", outcome="advice", reason_codes=["HEAT_RISK_GUARDRAIL"]
    )
    decision = notify.decide(
        recommendation=recommendation,
        baseline_action="KEEP_SETTING",
        answered=False,
        sent_today=99,
        last_safety_sent_at=None,
        last_safety_action=None,
        now=datetime(2026, 8, 3, 16, 0, tzinfo=UTC),  # 01:00 KST
        config=config,
        backoff_hold=True,
    )
    assert decision.send and decision.safety


@pytest.mark.parametrize("hold", [False, True])
def test_hold_blocks_ordinary_alerts_only_when_set(hold):
    config = notify.load_notify_config(
        __import__("pathlib").Path(__file__).resolve().parents[2] / "config" / "notify_v1.yaml"
    )
    recommendation = SimpleNamespace(action_code="VENTILATE", outcome="advice", reason_codes=[])
    decision = notify.decide(
        recommendation=recommendation,
        baseline_action="KEEP_SETTING",
        answered=False,
        sent_today=0,
        last_safety_sent_at=None,
        last_safety_action=None,
        now=datetime(2026, 8, 3, 3, 0, tzinfo=UTC),
        config=config,
        backoff_hold=hold,
    )
    assert decision.send is (not hold)
    assert decision.reason == ("backoff" if hold else "transition")
    assert decision.rebase is (not hold)  # 쉬는 동안에는 기준점을 그대로 둔다


# ---------- D-062 알림을 눌러 앱을 연 것도 반응 ----------


def test_opening_a_notification_counts_as_a_response(push):  # noqa: F811
    make, now, _, _ = push
    client = make()
    register(client)
    subscribe(client)
    seed_ignored(client, [now[0] - timedelta(hours=h) for h in (30, 20, 10)])
    assert streak(client)[0] == 3
    assert client.post("/api/v1/push/opened").status_code == 204
    assert streak(client)[0] == 0  # 앱을 열었으니 '반응 없음'이 아니다
    # 같은 알림을 연달아 눌러도 기록은 한 줄이다.
    assert client.post("/api/v1/push/opened").status_code == 204
    with client.app.state.session_factory() as db:
        opened = [e for e in db.query(NotificationEvent).all() if e.kind == "opened"]
    assert len(opened) == 1


def test_opened_requires_a_session(push):  # noqa: F811
    make, *_ = push
    assert make().post("/api/v1/push/opened").status_code == 401


def test_opened_record_does_not_move_the_baseline(push, monkeypatch):  # noqa: F811
    """'열었어요' 기록이 권고 알림의 기준점이나 하루 발송 수로 세어지지 않는다."""
    make, now, sender, secret = push
    client = make()
    register(client)
    subscribe(client)
    tick(client, secret)
    advance(now, minutes=15)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"transition": 1}
    advance(now, minutes=5)
    assert client.post("/api/v1/push/opened").status_code == 204
    advance(now, minutes=10)
    indoor(client, 27.0)
    assert tick(client, secret)["outcomes"] == {"same_action": 1}  # 기준점은 여전히 '환기'
    assert len(sender.sent) == 1
