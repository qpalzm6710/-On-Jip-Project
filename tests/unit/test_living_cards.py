"""생활 카드: 빨래 · 밤 · 제습 · 결로 (D-033). 외부 호출 없음."""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from app.domain.enums import (
    ActionCode,
    DataStatus,
    EnvKey,
    LivingCardCode,
    Mode,
    Quality,
    YesNoUnknown,
)
from app.domain.env import (
    EnvironmentSnapshot,
    EnvValue,
    ForecastHour,
    ForecastResult,
    IndoorReading,
)
from app.domain.recommendation import ComfortContext
from app.living import evaluate_cards, load_living_config
from app.rules.engine import load_rules

ROOT = Path(__file__).resolve().parents[2]
RULES = load_rules(ROOT / "config" / "rules_v0.yaml")
CONFIG = load_living_config(ROOT / "config" / "living_v1.yaml")
MORNING = datetime(2026, 8, 3, 0, 0, tzinfo=UTC)  # 09:00 KST
EVENING = datetime(2026, 8, 3, 12, 0, tzinfo=UTC)  # 21:00 KST
OUTDOOR = {
    EnvKey.TEMP_C: 24.0,
    EnvKey.HUMIDITY_PCT: 60.0,
    EnvKey.PTY: 0.0,
    EnvKey.WIND_MS: 1.0,
    EnvKey.PM10: 20.0,
    EnvKey.PM25: 10.0,
    EnvKey.PM10_GRADE: 1.0,
    EnvKey.PM25_GRADE: 1.0,
}


def forecast(now, hours=6, quality=Quality.VALID, **series):
    base = {"temp_c": 24.0, "humidity_pct": 60.0, "pty": 0.0, "wind_ms": 1.0}
    rows = []
    for i in range(1, hours + 1):
        values = {
            k: (v[i - 1] if isinstance(v, list) else v) for k, v in {**base, **series}.items()
        }
        rows.append(ForecastHour(valid_at=now + timedelta(hours=i), **values))
    return ForecastResult(
        hours=rows,
        source="kma.getUltraSrtFcst",
        issued_at=now - timedelta(minutes=30),
        fetched_at=now,
        quality=quality,
        mode=Mode.LIVE,
    )


def snapshot(now, fc="default", missing=(), **outdoor):
    values = {}
    for key, value in {**OUTDOOR, **outdoor}.items():
        if key in missing:
            values[key] = EnvValue.missing(key, "", "kma.test", Mode.LIVE, now)
        else:
            values[key] = EnvValue(
                key=key, value=value, unit="", source="kma.test", observed_at=now,
                fetched_at=now, quality=Quality.VALID, mode=Mode.LIVE,
            )  # fmt: skip
    return EnvironmentSnapshot(
        mode=Mode.LIVE,
        dong_code="4111574000",
        created_at=now,
        values=values,
        data_status=DataStatus.OK,
        forecast=forecast(now) if fc == "default" else fc,
    )


def indoor(now, temp, rh=None):
    return IndoorReading(
        observation_id="o1", temperature_c=temp, source="manual", observed_at=now,
        entered_at=now, mode=Mode.LIVE, humidity_pct=rh,
    )  # fmt: skip


def cards(
    now,
    snap=None,
    room=None,
    *,
    cooling=YesNoUnknown.UNKNOWN,
    action=ActionCode.KEEP_SETTING,
    reasons=(),
    fresh=True,
    config=CONFIG,
    local_hour=None,
):
    found = evaluate_cards(
        snapshot=snap or snapshot(now),
        indoor=room,
        indoor_fresh=fresh,
        comfort=ComfortContext(has_cooling=cooling),
        recommendation=SimpleNamespace(action_code=action, reason_codes=list(reasons)),
        rules=RULES,
        config=config,
        now=now,
        local_hour=local_hour,
    )
    return {c.code: c for c in found}


# ---------- 빨래 ----------


def test_laundry_ok_needs_dry_forecast_and_confirmed_clean_air():
    found = cards(MORNING)
    card = found[LivingCardCode.LAUNDRY_OK]
    assert "비 소식이 없고" in card.message and "습도 최고 60%" in card.message
    assert card.basis[0].startswith("기상청 초단기예보 (오전 8시 발표")
    assert LivingCardCode.LAUNDRY_HOLD not in found


def test_laundry_hold_names_the_hour_rain_is_expected():
    snap = snapshot(MORNING, forecast(MORNING, pty=[0, 0, 1, 1, 0, 0]))
    card = cards(MORNING, snap)[LivingCardCode.LAUNDRY_HOLD]
    assert "오후 12시쯤 비나 눈 소식" in card.message and "건조기" in card.message


def test_laundry_hold_when_raining_now_or_humid_or_dusty():
    assert (
        "지금 비나 눈"
        in cards(MORNING, snapshot(MORNING, **{EnvKey.PTY: 1.0}))[
            LivingCardCode.LAUNDRY_HOLD
        ].message
    )
    humid = snapshot(MORNING, forecast(MORNING, humidity_pct=[60, 70, 85, 80, 70, 60]))
    assert "습도 최고 85%" in cards(MORNING, humid)[LivingCardCode.LAUNDRY_HOLD].message
    dusty = snapshot(MORNING, **{EnvKey.PM25_GRADE: 3.0})
    assert "미세먼지가 나빠요" in cards(MORNING, dusty)[LivingCardCode.LAUNDRY_HOLD].message


def test_laundry_threshold_is_inclusive_and_comes_from_config():
    limit = CONFIG.laundry.humid_rh_pct
    at = snapshot(MORNING, forecast(MORNING, humidity_pct=limit))
    below = snapshot(MORNING, forecast(MORNING, humidity_pct=limit - 0.1))
    assert LivingCardCode.LAUNDRY_HOLD in cards(MORNING, at)
    assert LivingCardCode.LAUNDRY_OK in cards(MORNING, below)


@pytest.mark.parametrize(
    "snap",
    [
        snapshot(MORNING, None),  # 예보 미연결
        snapshot(MORNING, forecast(MORNING, quality=Quality.STALE)),
        snapshot(MORNING, forecast(MORNING, quality=Quality.MISSING)),
        snapshot(MORNING, forecast(MORNING, hours=2)),  # 시각이 너무 적다
        snapshot(MORNING, forecast(MORNING, pty=[0, None, 0, 0, 0, 0])),  # 비 예보가 비어 있다
        snapshot(MORNING, forecast(MORNING, humidity_pct=[60, None, 60, 60, 60, 60])),
        snapshot(
            MORNING, missing=(EnvKey.PM10_GRADE,)
        ),  # 대기질을 모르면 '좋은 날'이라 하지 않는다
    ],
)
def test_laundry_says_nothing_when_it_cannot_confirm(snap):
    found = cards(MORNING, snap)
    assert LivingCardCode.LAUNDRY_OK not in found and LivingCardCode.LAUNDRY_HOLD not in found


def test_unconfirmed_air_never_hides_a_confirmed_rain_warning():
    snap = snapshot(
        MORNING, forecast(MORNING, pty=[0, 1, 0, 0, 0, 0]), missing=(EnvKey.PM10_GRADE,)
    )
    assert LivingCardCode.LAUNDRY_HOLD in cards(MORNING, snap)


def test_laundry_only_in_its_hours():
    assert LivingCardCode.LAUNDRY_OK not in cards(EVENING)
    for hour, shown in ((5, False), (6, True), (15, True), (16, False)):
        assert (LivingCardCode.LAUNDRY_OK in cards(MORNING, local_hour=hour)) is shown, hour


# ---------- 밤 ----------


def test_tropical_night_with_cooling_suggests_setpoint_from_config():
    snap = snapshot(EVENING, forecast(EVENING, temp_c=[28, 27, 26.5, 26, 25.5, 25]))
    card = cards(EVENING, snap, cooling=YesNoUnknown.YES)[LivingCardCode.NIGHT_SETPOINT]
    assert "25℃ 아래로 내려가지 않아요" in card.message
    assert f"{CONFIG.night.setpoint_c:g}℃ 안팎" in card.message


@pytest.mark.parametrize("cooling", [YesNoUnknown.NO, YesNoUnknown.UNKNOWN])
def test_tropical_night_without_cooling_gives_no_setpoint(cooling):
    snap = snapshot(EVENING, forecast(EVENING, temp_c=26.0))
    found = cards(EVENING, snap, cooling=cooling)
    card = found[LivingCardCode.NIGHT_TROPICAL]
    assert "에어컨" not in card.message and "더워요" in card.message
    assert LivingCardCode.NIGHT_SETPOINT not in found


def test_night_vent_later_names_the_first_cooler_dry_hour():
    snap = snapshot(EVENING, forecast(EVENING, temp_c=[26, 25.5, 25, 24.5, 24, 23]))
    card = cards(EVENING, snap, indoor(EVENING, 27.0))[LivingCardCode.NIGHT_VENT_LATER]
    # 집 안 27 − 여유 1.5 = 25.5 이하가 되는 첫 시각: +2시간 = 23시
    assert card.title == "오후 11시쯤 바깥이 더 시원해져요"
    assert "25.5℃까지" in card.message and "집 안 27℃" in card.message


def test_night_vent_later_skips_rainy_hours_and_needs_indoor():
    series = {"temp_c": [26, 25, 24, 24, 24, 24], "pty": [0, 1, 1, 0, 0, 0]}
    snap = snapshot(EVENING, forecast(EVENING, **series))
    assert cards(EVENING, snap, indoor(EVENING, 27.0))[
        LivingCardCode.NIGHT_VENT_LATER
    ].title.startswith("오전 1시쯤")
    assert LivingCardCode.NIGHT_VENT_LATER not in cards(EVENING, snap)  # 집 안 온도를 모른다
    already = cards(EVENING, snap, indoor(EVENING, 27.0), action=ActionCode.VENTILATE)
    assert LivingCardCode.NIGHT_VENT_LATER not in already  # 지금 이미 환기 권고 중


def test_night_needs_complete_temperature_forecast():
    snap = snapshot(EVENING, forecast(EVENING, temp_c=[26, None, 26, 26, 26, 26]))
    assert not {c for c in cards(EVENING, snap) if c.name.startswith("NIGHT")}
    assert not {c for c in cards(MORNING) if c.name.startswith("NIGHT")}  # 아침에는 내지 않는다


# ---------- 제습 ----------


def test_dehumidify_when_outside_air_is_not_drier():
    snap = snapshot(MORNING, **{EnvKey.TEMP_C: 25.0, EnvKey.HUMIDITY_PCT: 85.0})
    card = cards(MORNING, snap, indoor(MORNING, 26.0, 75.0))[LivingCardCode.DEHUMIDIFY]
    assert "습도가 75%" in card.message and "있다면" in card.message


def test_no_dehumidify_when_ventilation_can_remove_moisture_or_humidity_is_fine():
    dry_outside = snapshot(MORNING, **{EnvKey.TEMP_C: 20.0, EnvKey.HUMIDITY_PCT: 40.0})
    assert LivingCardCode.DEHUMIDIFY not in cards(MORNING, dry_outside, indoor(MORNING, 26.0, 75.0))
    humid = snapshot(MORNING, **{EnvKey.HUMIDITY_PCT: 90.0})
    limit = CONFIG.dehumidify.indoor_rh_pct
    assert LivingCardCode.DEHUMIDIFY not in cards(MORNING, humid, indoor(MORNING, 26.0, limit - 1))
    assert LivingCardCode.DEHUMIDIFY in cards(MORNING, humid, indoor(MORNING, 26.0, limit))


def test_dehumidify_needs_indoor_humidity_and_confirmed_outdoor():
    humid = snapshot(MORNING, **{EnvKey.HUMIDITY_PCT: 90.0})
    assert LivingCardCode.DEHUMIDIFY not in cards(MORNING, humid, indoor(MORNING, 26.0))
    unknown = snapshot(MORNING, missing=(EnvKey.HUMIDITY_PCT,))
    assert LivingCardCode.DEHUMIDIFY not in cards(MORNING, unknown, indoor(MORNING, 26.0, 80.0))


def test_summer_night_prefers_air_conditioner_over_dehumidifier():
    late = datetime(2026, 8, 3, 14, 0, tzinfo=UTC)  # 23:00 KST
    found = cards(late, snapshot(late, None), indoor(late, 27.0, 80.0))
    assert "방을 덥혀요" in found[LivingCardCode.DEHUMIDIFIER_NOT_AT_NIGHT].message
    assert LivingCardCode.DEHUMIDIFY not in found
    cool = cards(
        late, snapshot(late, None, **{EnvKey.HUMIDITY_PCT: 95.0}), indoor(late, 22.0, 80.0)
    )
    assert LivingCardCode.DEHUMIDIFIER_NOT_AT_NIGHT not in cool  # 덥지 않은 밤


# ---------- 겨울 결로 ----------

WINTER = datetime(2026, 1, 15, 1, 0, tzinfo=UTC)  # 10:00 KST


def test_condensation_when_indoor_dew_point_reaches_estimated_wall_temperature():
    # 바깥 -5, 집 안 20 → 창 주변·모서리 -5 + 0.6×25 = 10℃, 보통 외벽 -5 + 0.75×25 ≈ 14℃.
    # 집 안 20℃ 60% 의 이슬점 ≈ 12.0℃ → 창 주변·모서리만 위험 (D-049)
    snap = snapshot(WINTER, None, **{EnvKey.TEMP_C: -5.0})
    card = cards(WINTER, snap, indoor(WINTER, 20.0, 60.0))[LivingCardCode.CONDENSATION_VENT]
    assert card.title == "창 주변과 모서리에 물이 맺힐 수 있어요"
    assert "이슬점 12.0℃" in card.message and "추정 10℃" in card.message
    # 80% 면 이슬점 ≈ 16.4℃ → 보통 외벽까지 위험
    wide = cards(WINTER, snap, indoor(WINTER, 20.0, 80.0))[LivingCardCode.CONDENSATION_VENT]
    assert wide.title == "벽과 창에 물이 맺히기 쉬워요" and "추정 10~14℃" in wide.message
    assert "5분만 활짝" in card.message
    assert "외벽 표면온도는 추정값" in card.basis
    assert "난방" not in card.title + card.message  # AGENTS.md 7


def test_no_condensation_card_when_air_is_dry_or_outside_is_mild():
    cold = snapshot(WINTER, None, **{EnvKey.TEMP_C: -5.0})
    assert LivingCardCode.CONDENSATION_VENT not in cards(WINTER, cold, indoor(WINTER, 20.0, 35.0))
    mild = snapshot(WINTER, None, **{EnvKey.TEMP_C: CONFIG.condensation.outdoor_max_c + 0.1})
    assert LivingCardCode.CONDENSATION_VENT not in cards(WINTER, mild, indoor(WINTER, 20.0, 90.0))
    assert LivingCardCode.CONDENSATION_VENT not in cards(WINTER, cold, indoor(WINTER, 20.0))


def test_condensation_risk_suppresses_good_laundry_day():
    # 겨울 아침, 예보는 맑고 건조하다. 그래도 결로 위험이 있으면 실내 건조를 권하지 않는다.
    snap = snapshot(
        WINTER, forecast(WINTER, temp_c=-5.0, humidity_pct=50.0), **{EnvKey.TEMP_C: -5.0}
    )
    humid_room = cards(WINTER, snap, indoor(WINTER, 20.0, 60.0))
    assert LivingCardCode.CONDENSATION_VENT in humid_room
    assert LivingCardCode.LAUNDRY_OK not in humid_room
    dry_room = cards(WINTER, snap, indoor(WINTER, 20.0, 35.0))
    assert LivingCardCode.LAUNDRY_OK in dry_room  # 결로 위험이 없으면 그대로 나온다


def test_condensation_uses_exhaust_fan_when_window_cannot_open():
    dusty = snapshot(WINTER, None, **{EnvKey.TEMP_C: -5.0, EnvKey.PM10_GRADE: 4.0})
    message = cards(WINTER, dusty, indoor(WINTER, 20.0, 60.0))[
        LivingCardCode.CONDENSATION_VENT
    ].message
    assert "환풍기" in message and "5분만 활짝" not in message


# ---------- 공통 ----------


@pytest.mark.parametrize("reason", ["HEAT_RISK_GUARDRAIL", "DEMO_HEAT_ALERT", "DEMO_COLD_ALERT"])
def test_no_living_cards_during_safety_advice(reason):
    assert cards(MORNING, reasons=(reason,)) == {}


def test_no_living_cards_at_or_above_the_cooling_threshold():
    hot = RULES.cooling_required_indoor_c
    assert cards(MORNING, room=indoor(MORNING, hot)) == {}
    assert LivingCardCode.LAUNDRY_OK in cards(MORNING, room=indoor(MORNING, hot - 0.5))


def test_stale_indoor_reading_is_not_used():
    late = datetime(2026, 8, 3, 14, 0, tzinfo=UTC)
    assert cards(late, snapshot(late, None), indoor(late, 27.0, 80.0), fresh=False) == {}


def test_modes_and_sections_can_be_switched_off_in_config():
    live_off = CONFIG.model_copy(update={"enabled_modes": [Mode.DEMO]})
    assert cards(MORNING, config=live_off) == {}
    no_laundry = CONFIG.model_copy(
        update={"laundry": CONFIG.laundry.model_copy(update={"enabled": False})}
    )
    assert cards(MORNING, config=no_laundry) == {}


def test_config_rejects_unknown_keys_and_impossible_values(tmp_path):
    import yaml

    raw = yaml.safe_load((ROOT / "config" / "living_v1.yaml").read_text(encoding="utf-8"))
    for mutate in (
        lambda d: d.update(extra=1),
        lambda d: d["condensation"].update(surface_factor_weak=1.5),
        lambda d: d["condensation"].update(surface_factor_weak=0.8),  # typical(0.75)보다 큼
        lambda d: d["laundry"].update(window_h=12),  # 초단기예보 범위(6시간)를 넘는다
    ):
        data = yaml.safe_load(yaml.safe_dump(raw))
        mutate(data)
        path = tmp_path / "living.yaml"
        path.write_text(yaml.safe_dump(data), encoding="utf-8")
        with pytest.raises(ValueError):
            load_living_config(path)
