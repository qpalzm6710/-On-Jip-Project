"""알림 발송 판단(D-031). 외부 호출 없음."""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from app import notify
from app.domain.enums import ActionCode, Outcome

CONFIG = notify.load_notify_config(Path(__file__).parents[2] / "config" / "notify_v1.yaml")
NOON = datetime(2026, 8, 1, 3, 0, tzinfo=UTC)  # 12:00 KST
NIGHT = datetime(2026, 8, 1, 15, 0, tzinfo=UTC)  # 00:00 KST


def rec(action=ActionCode.VENTILATE, outcome=Outcome.ADVICE, reasons=()):
    return SimpleNamespace(
        id="r1",
        action_code=action,
        outcome=outcome,
        reason_codes=list(reasons),
        title="창문을 열어 주세요",
        message="바깥이 더 시원해요.",
    )


def decide(recommendation=None, *, now=NOON, **kw):
    args = {
        "recommendation": recommendation or rec(),
        "baseline_action": "KEEP_SETTING",
        "answered": False,
        "sent_today": 0,
        "last_safety_sent_at": None,
        "last_safety_action": None,
        "now": now,
        "config": CONFIG,
    }
    args.update(kw)
    return notify.decide(**args)


def test_config_values_are_loaded_from_yaml():
    assert CONFIG.daily_cap == 4  # D-062: 되풀이 간격이 따로 있어 상한은 '퓨즈'로만 둔다
    assert CONFIG.repeat_gap_min == 120
    assert ActionCode.VENTILATE in CONFIG.notify_actions
    # 답만 요구하는 행동·보류·유지는 알리지 않는다.
    for silent in (
        ActionCode.CHECK_COMFORT,
        ActionCode.KEEP_SETTING,
        ActionCode.HOLD_DATA_MISSING,
        ActionCode.USE_HEATING,  # 동절기 난방은 Phase 2 (AGENTS.md 7)
    ):
        assert silent not in CONFIG.notify_actions


@pytest.mark.parametrize(
    ("kst", "quiet"),
    [("22:29", False), ("22:30", True), ("23:59", True), ("00:00", True), ("06:59", True),
     ("07:00", False), ("12:00", False)],
)  # fmt: skip
def test_quiet_hours_wrap_midnight_in_korean_time(kst, quiet):
    hour, minute = map(int, kst.split(":"))
    local = datetime(2026, 8, 1, hour, minute, tzinfo=notify.KST)
    assert CONFIG.is_quiet(local.astimezone(UTC)) is quiet


@pytest.mark.parametrize(
    ("endpoint", "ok"),
    [
        ("https://fcm.googleapis.com/fcm/send/abc", True),
        ("https://updates.push.services.mozilla.com/wpush/v2/abc", True),
        ("https://web.push.apple.com/abc", True),
        ("https://db5p.notify.windows.com/w/?token=abc", True),
        ("http://fcm.googleapis.com/fcm/send/abc", False),  # https만
        ("https://fcm.googleapis.com.evil.example/abc", False),
        ("https://evilfcm.googleapis.com/abc", False),  # 정확히 일치해야 하는 호스트
        ("https://fcm.googleapis.com@169.254.169.254/abc", False),  # userinfo 속임
        ("https://169.254.169.254/latest/meta-data", False),
        ("https://localhost/abc", False),
        ("https://push.apple.com.evil.example/abc", False),
        ("not a url", False),
        ("", False),
    ],
)
def test_only_known_push_services_are_accepted(endpoint, ok):
    assert CONFIG.is_allowed_endpoint(endpoint) is ok


def test_first_look_sets_the_baseline_without_sending():
    d = decide(baseline_action=None)
    assert (d.send, d.rebase, d.reason) == (False, True, "first_seen")


def test_same_action_is_not_repeated():
    d = decide(baseline_action="VENTILATE")
    assert (d.send, d.rebase, d.reason) == (False, False, "same_action")


def test_changed_action_is_sent_and_moves_the_baseline():
    d = decide()
    assert (d.send, d.rebase, d.reason, d.safety) == (True, True, "transition", False)


@pytest.mark.parametrize(
    ("action", "outcome"),
    [
        (ActionCode.CHECK_COMFORT, Outcome.NO_MATCH),
        (ActionCode.HOLD_DATA_MISSING, Outcome.HOLD),
        (ActionCode.USE_HEATING, Outcome.ADVICE),
        (ActionCode.VENTILATE, Outcome.HOLD),
    ],
)
def test_non_actionable_results_move_the_baseline_silently(action, outcome):
    d = decide(rec(action, outcome), baseline_action="BLOCK_HEAT")
    assert (d.send, d.rebase, d.reason) == (False, True, "not_actionable")


def test_already_answered_recommendation_is_not_sent():
    d = decide(answered=True)
    assert (d.send, d.rebase, d.reason) == (False, True, "answered")


def test_quiet_hours_keep_the_baseline_so_morning_can_still_notify():
    d = decide(now=NIGHT)
    assert (d.send, d.rebase, d.reason) == (False, False, "quiet_hours")


def test_daily_cap_keeps_the_baseline():
    d = decide(sent_today=CONFIG.daily_cap)
    assert (d.send, d.rebase, d.reason) == (False, False, "daily_cap")
    assert decide(sent_today=CONFIG.daily_cap - 1).send is True


def test_safety_ignores_quiet_hours_and_cap():
    guard = rec(ActionCode.USE_COOLING, reasons=("HEAT_RISK_GUARDRAIL",))
    d = decide(guard, now=NIGHT, sent_today=99)
    assert (d.send, d.rebase, d.reason, d.safety) == (True, True, "safety", True)


def test_safety_is_not_repeated_within_the_window_but_is_after_it():
    guard = rec(ActionCode.USE_COOLING, reasons=("HEAT_RISK_GUARDRAIL",))
    window = timedelta(minutes=CONFIG.safety_repeat_min)
    recent = decide(
        guard,
        last_safety_sent_at=NOON - window + timedelta(minutes=1),
        last_safety_action="USE_COOLING",
    )
    assert (recent.send, recent.rebase, recent.reason) == (False, False, "safety_repeat")
    later = decide(guard, last_safety_sent_at=NOON - window, last_safety_action="USE_COOLING")
    assert later.send is True
    # 다른 안전 행동에서 바뀐 것은 창 안이어도 알린다. D-046 전의 쉼터 안내 뒤 냉방 권고가 그 예다.
    other = decide(guard, last_safety_sent_at=NOON, last_safety_action="GO_SHELTER")
    assert other.send is True


def test_safety_already_known_is_not_resent():
    guard = rec(ActionCode.USE_COOLING, reasons=("HEAT_RISK_GUARDRAIL",))
    known = decide(guard, baseline_action="USE_COOLING", baseline_safety=True)
    assert (known.send, known.rebase, known.reason) == (False, False, "same_action")


def test_escalation_to_safety_is_sent_even_when_the_action_code_is_the_same():
    """D-095: [3단계] 냉방 → [4단계] 위험은 행동 코드가 같다. 그래도 안전 알림은 간다."""
    guard = rec(ActionCode.USE_COOLING, reasons=("HEAT_RISK_GUARDRAIL",))
    d = decide(
        guard, baseline_action="USE_COOLING", baseline_safety=False, now=NIGHT, sent_today=99
    )
    assert (d.send, d.rebase, d.reason, d.safety) == (True, True, "safety", True)
    # 냉방기가 없는 집은 두 단계 모두 '더위 주의'다.
    warn = rec(ActionCode.HEAT_WARNING, reasons=("HEAT_RISK_GUARDRAIL", "COOLING_UNAVAILABLE"))
    assert decide(warn, baseline_action="HEAT_WARNING").reason == "safety"


def test_escalation_still_respects_answered_and_the_safety_repeat_window():
    guard = rec(ActionCode.USE_COOLING, reasons=("HEAT_RISK_GUARDRAIL",))
    answered = decide(guard, baseline_action="USE_COOLING", answered=True)
    assert (answered.send, answered.rebase, answered.reason) == (False, True, "answered")
    recent = decide(
        guard,
        baseline_action="USE_COOLING",
        last_safety_sent_at=NOON - timedelta(minutes=1),
        last_safety_action="USE_COOLING",
    )
    assert (recent.send, recent.rebase, recent.reason) == (False, False, "safety_repeat")


def test_same_action_without_a_safety_reason_is_unchanged_by_the_baseline_level():
    cooling = rec(ActionCode.USE_COOLING)
    for baseline_safety in (False, True):  # [4단계] → [3단계]로 내려온 것은 알리지 않는다
        d = decide(cooling, baseline_action="USE_COOLING", baseline_safety=baseline_safety)
        assert d.reason == "same_action"


def test_payload_is_the_recommendation_text_only():
    import json

    payload = json.loads(notify.build_payload(rec()))
    assert payload == {
        "title": "창문을 열어 주세요",
        "body": "바깥이 더 시원해요.",
        "url": "/home",
        "tag": "onjip-recommendation",
        "recommendation_id": "r1",
    }
    demo = json.loads(notify.build_payload(rec(), demo=True))
    assert demo["title"] == "[시연] 창문을 열어 주세요"
    assert json.loads(notify.build_test_payload(demo=True))["title"].startswith("[시연] ")


# ---------- 옷차림 알림 (F-013) ----------

MORNING = datetime(2026, 7, 31, 23, 0, tzinfo=UTC)  # 08:00 KST, 시간대 안


def decide_outfit(*, now=MORNING, prefs=None, **kw):
    args = {
        "now": now,
        "config": CONFIG,
        "prefs": prefs or notify.HouseholdPrefs(outfit=True),
        "sent_today": 0,
        "sent_outfit_today": False,
        "safety_today": False,
    }
    return notify.decide_outfit(**{**args, **kw})


def test_outfit_alert_is_opt_in_once_a_day_in_the_morning_window():
    assert decide_outfit() is None  # 보내도 된다
    assert decide_outfit(prefs=notify.HouseholdPrefs()) == "off"  # 기본은 꺼짐
    assert decide_outfit(sent_outfit_today=True) == "off"
    assert decide_outfit(now=MORNING - timedelta(minutes=31)) == "off"  # 07:29
    assert decide_outfit(now=MORNING - timedelta(minutes=30)) is None  # 07:30
    assert decide_outfit(now=MORNING + timedelta(minutes=59)) is None  # 08:59
    assert decide_outfit(now=MORNING + timedelta(hours=1)) == "off"  # 09:00
    off = CONFIG.model_copy(update={"outfit_push": None})
    assert decide_outfit(config=off) == "off"
    disabled = CONFIG.model_copy(
        update={"outfit_push": CONFIG.outfit_push.model_copy(update={"enabled": False})}
    )
    assert decide_outfit(config=disabled) == "off"


def test_outfit_alert_yields_to_safety_quiet_hours_and_the_daily_cap():
    assert decide_outfit(safety_today=True) == "outfit_safety_first"
    late_sleeper = notify.HouseholdPrefs(
        outfit=True, quiet_start=notify.time(23, 0), quiet_end=notify.time(8, 30)
    )
    assert decide_outfit(prefs=late_sleeper) == "outfit_quiet_hours"
    assert decide_outfit(prefs=late_sleeper, now=MORNING + timedelta(minutes=30)) is None
    assert decide_outfit(sent_today=CONFIG.daily_cap) == "outfit_daily_cap"
    assert decide_outfit(sent_today=CONFIG.daily_cap - 1) is None
    # 권고 알림을 꺼 둔 가구도 옷차림 알림은 따로 켤 수 있다.
    assert decide_outfit(prefs=notify.HouseholdPrefs(outfit=True, recommendation=False)) is None


def test_outfit_window_stays_outside_the_default_quiet_hours():
    """기본 설정 그대로인 가구가 켰을 때 아예 가지 않는 일이 없어야 한다."""
    window = CONFIG.outfit_push
    assert not notify.in_quiet(
        MORNING - timedelta(minutes=30), CONFIG.quiet_start, CONFIG.quiet_end
    )
    assert window.window_start >= CONFIG.quiet_end and window.window_start < window.window_end


def test_outfit_payload_opens_the_outfit_page_and_says_it_is_a_reference():
    import json

    payload = json.loads(notify.build_outfit_payload("겉옷을 챙기세요."))
    assert payload == {
        "title": "오늘 옷차림 · 참고용",
        "body": "겉옷을 챙기세요.",
        "url": "/outfit",
        "tag": "onjip-outfit",
    }
    assert json.loads(notify.build_outfit_payload("x", demo=True))["title"].startswith("[시연] ")


def test_household_prefs_treat_unset_outfit_as_off():
    household = SimpleNamespace(
        notify_recommendation=None,
        notify_living=None,
        notify_outfit=None,
        quiet_enabled=None,
        quiet_start=None,
        quiet_end=None,
    )
    prefs = notify.household_prefs(household)
    assert prefs.recommendation and not prefs.outfit  # 다른 항목은 값이 없으면 켜짐, 옷차림은 꺼짐
    household.notify_outfit = True
    assert notify.household_prefs(household).outfit


def test_kst_day_start():
    # 2026-08-01 15:30 UTC = 8월 2일 00:30 KST → 그날 0시는 8월 1일 15:00 UTC
    start = notify.kst_day_start(datetime(2026, 8, 1, 15, 30, tzinfo=UTC))
    assert start.astimezone(UTC) == datetime(2026, 8, 1, 15, 0, tzinfo=UTC)
    # D-082: DB 의 시각(UTC)과 견주므로 UTC 로 돌려준다. SQLite 는 시간대 없이 숫자만 견준다.
    assert start.utcoffset() == timedelta(0)


# ---------- 전송 (푸시 서비스는 부르지 않는다: 가짜 세션) ----------


class FakeSession:
    def __init__(self, status=201):
        self.status = status
        self.calls = []

    def post(self, url, data=None, headers=None, timeout=None, **kwargs):
        self.calls.append(SimpleNamespace(url=url, data=data, headers=headers, timeout=timeout))
        return SimpleNamespace(status_code=self.status, reason="x", text="body", headers={})


def browser_subscription():
    """브라우저가 만드는 것과 같은 형식의 구독(P-256 공개 키 + 16바이트 auth)."""
    import os
    from base64 import urlsafe_b64encode

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    point = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    b64 = lambda raw: urlsafe_b64encode(raw).rstrip(b"=").decode()  # noqa: E731
    return SimpleNamespace(
        endpoint="https://fcm.googleapis.com/fcm/send/secret-device-token",
        p256dh=b64(point),
        auth=b64(os.urandom(16)),
    )


def vapid_settings():
    from pydantic import SecretStr

    public, private = notify.generate_vapid_keypair()
    return SimpleNamespace(
        vapid_public_key=public,
        vapid_private_key=SecretStr(private),
        vapid_subject="mailto:team@example.invalid",
        http_timeout_s=3.0,
    )


def test_generated_keypair_has_browser_format():
    from base64 import urlsafe_b64decode

    public, private = notify.generate_vapid_keypair()
    raw_public = urlsafe_b64decode(public + "=" * (-len(public) % 4))
    assert len(raw_public) == 65 and raw_public[0] == 4  # 비압축 P-256 좌표
    assert len(urlsafe_b64decode(private + "=" * (-len(private) % 4))) == 32
    assert "=" not in public + private


def test_send_encrypts_signs_with_our_key_and_sets_ttl(caplog):
    settings, session, subscription = vapid_settings(), FakeSession(), browser_subscription()
    payload = notify.build_payload(rec())
    with caplog.at_level("DEBUG"):
        result = notify.send_webpush(
            subscription, payload, settings=settings, config=CONFIG, session=session
        )
    assert result == notify.SendResult(ok=True)
    (call,) = session.calls
    assert call.url == subscription.endpoint
    headers = {k.lower(): v for k, v in call.headers.items()}
    assert headers["ttl"] == str(CONFIG.ttl_s)
    assert headers["content-encoding"] == "aes128gcm"
    # 브라우저에 내려준 공개 키와 서명에 쓴 키가 같아야 푸시 서비스가 받아 준다.
    assert f"k={settings.vapid_public_key}" in headers["authorization"]
    assert call.timeout == settings.http_timeout_s
    assert "창문" not in repr(call.data) and payload.encode() not in call.data  # 암호화됨
    assert "secret-device-token" not in caplog.text
    assert settings.vapid_private_key.get_secret_value() not in caplog.text


@pytest.mark.parametrize(
    ("status", "gone"), [(404, True), (410, True), (400, False), (429, False), (500, False)]
)
def test_send_reports_gone_subscriptions_without_logging_them(status, gone, caplog):
    result = notify.send_webpush(
        browser_subscription(),
        "{}",
        settings=vapid_settings(),
        config=CONFIG,
        session=FakeSession(status),
    )
    assert result == notify.SendResult(ok=False, gone=gone, status=status)
    assert "secret-device-token" not in caplog.text and "body" not in caplog.text


def test_send_survives_network_errors(caplog):
    class Broken:
        def post(self, *args, **kwargs):
            raise OSError("connect to https://fcm.googleapis.com/fcm/send/secret-device-token")

    result = notify.send_webpush(
        browser_subscription(), "{}", settings=vapid_settings(), config=CONFIG, session=Broken()
    )
    assert result == notify.SendResult(ok=False)
    assert "secret-device-token" not in caplog.text


def test_default_session_does_not_follow_redirects():
    assert notify._push_session().max_redirects == 0
