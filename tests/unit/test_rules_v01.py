"""QA X1: hold vs no-match vs advice, and rules v0.1 (comfort_based_hvac)."""

from datetime import UTC, datetime
from pathlib import Path

import pytest
from app.domain.enums import ActionCode as A
from app.domain.enums import ComfortFeeling as F
from app.domain.enums import DataStatus, HeatingType, Mode, Outcome, Quality, YesNoUnknown
from app.domain.enums import EnvKey as K
from app.domain.enums import ReasonCode as R
from app.domain.env import EnvironmentSnapshot, EnvValue, IndoorReading
from app.domain.recommendation import ComfortContext
from app.rules.engine import evaluate, load_rules

NOW = datetime(2026, 10, 26, 4, 0, tzinfo=UTC)
RULES_PATH = Path(__file__).resolve().parents[2] / "config/rules_v0.yaml"
WEATHER = (K.TEMP_C, K.PTY, K.WIND_MS, K.HUMIDITY_PCT)


@pytest.fixture
def rules():
    return load_rules(RULES_PATH).model_copy(update={"comfort_based_hvac": True})


def snapshot(outdoor_c=17.0, pm_missing=False, pty=0):
    data = {
        K.TEMP_C: outdoor_c,
        K.PTY: pty,
        K.WIND_MS: 1.0,
        K.HUMIDITY_PCT: 60,
        K.PM10_GRADE: None if pm_missing else 1,
        K.PM25_GRADE: None if pm_missing else 1,
    }
    return EnvironmentSnapshot(
        mode=Mode.LIVE,
        dong_code="4111574000",
        created_at=NOW,
        data_status=DataStatus.PARTIAL if pm_missing else DataStatus.OK,
        values={
            k: EnvValue(
                key=k,
                value=v,
                unit="test",
                source="kma.getUltraSrtNcst" if k in WEATHER else "airkorea.x",
                observed_at=NOW,
                fetched_at=NOW,
                quality=Quality.MISSING if v is None else Quality.VALID,
                mode=Mode.LIVE,
            )
            for k, v in data.items()
        },
    )


def indoor(temp):
    return IndoorReading(
        observation_id="obs",
        temperature_c=temp,
        source="manual",
        observed_at=NOW,
        entered_at=NOW,
        mode=Mode.LIVE,
        humidity_pct=70,  # D-036: 환기 판단에는 집 안 습도가 필요하다 (온습도계 가구)
    )


def ctx(feeling=None, cooling=YesNoUnknown.YES, heating=HeatingType.INDIVIDUAL_GAS):
    return ComfortContext(feeling=feeling, has_cooling=cooling, heating_type=heating)


def test_hot_with_cooling_and_pm_missing_gives_cooling(rules):
    r = evaluate(snapshot(pm_missing=True), indoor(27), rules, NOW, comfort=ctx(F.HOT))
    assert r.action_code == A.USE_COOLING
    assert r.outcome == Outcome.ADVICE
    assert R.COMFORT_HOT in r.reason_codes
    assert "덥다고 하셨어요. 냉방을 켜 보세요." in r.message
    assert "안전" not in r.message + r.title


def test_cold_with_individual_heating_gives_heating(rules):
    r = evaluate(snapshot(outdoor_c=17), indoor(12), rules, NOW, comfort=ctx(F.COLD))
    assert r.action_code == A.USE_HEATING
    assert r.outcome == Outcome.ADVICE
    assert "춥다고 하셨어요. 난방을 켜 보세요." in r.message


def test_pm_missing_without_comfort_is_hold(rules):
    r = evaluate(snapshot(pm_missing=True), indoor(27), rules, NOW, comfort=ctx())
    assert r.action_code == A.HOLD_DATA_MISSING
    assert r.outcome == Outcome.HOLD
    assert R.AIR_DATA_MISSING in r.reason_codes
    assert R.WEATHER_DATA_MISSING not in r.reason_codes
    assert "쉬고 있어요" in r.title


def test_v01_off_hot_is_hold_not_keep(rules):
    off = rules.model_copy(update={"comfort_based_hvac": False})
    r = evaluate(snapshot(pm_missing=True), indoor(27), off, NOW, comfort=ctx(F.HOT))
    assert r.action_code == A.HOLD_DATA_MISSING
    assert r.action_code != A.KEEP_SETTING
    assert R.COMFORT_HOT in r.reason_codes


@pytest.mark.parametrize("enabled", [True, False])
@pytest.mark.parametrize("feeling", [F.HOT, F.COLD])
def test_hot_or_cold_never_keep_setting(rules, enabled, feeling):
    """All data valid, outside not cooler: v0 would say KEEP_SETTING."""
    cfg = rules.model_copy(update={"comfort_based_hvac": enabled})
    no_device = ctx(feeling, cooling=YesNoUnknown.NO, heating=HeatingType.UNKNOWN)
    for c in (ctx(feeling), no_device):
        r = evaluate(snapshot(outdoor_c=25), indoor(25), cfg, NOW, comfort=c)
        assert r.action_code != A.KEEP_SETTING
        assert r.title != "지금은 특별히 바꿀 것이 없어요"


@pytest.mark.parametrize("feeling", [None, F.OK])
def test_keep_setting_only_for_ok_or_no_answer(rules, feeling):
    r = evaluate(snapshot(outdoor_c=25), indoor(25), rules, NOW, comfort=ctx(feeling))
    assert r.action_code == A.KEEP_SETTING
    assert r.outcome == Outcome.NO_MATCH


def test_no_cooling_device_is_never_told_to_cool(rules):
    """D-046: 냉방기가 없는 가구에는 냉방을 권하지 않고 더위 안전 수칙만 준다."""
    c = ctx(F.HOT, cooling=YesNoUnknown.NO)
    r = evaluate(snapshot(pm_missing=True), indoor(27), rules, NOW, comfort=c)
    assert r.action_code == A.HEAT_WARNING
    assert R.COOLING_UNAVAILABLE in r.reason_codes
    assert "냉방" not in r.title + r.message


def test_unknown_heating_guides_to_difficult(rules):
    c = ctx(F.COLD, heating=HeatingType.UNKNOWN)
    r = evaluate(snapshot(), indoor(12), rules, NOW, comfort=c)
    assert r.action_code == A.USE_HEATING
    assert R.HEATING_UNCONFIRMED in r.reason_codes
    assert "하기 어려워요" in r.message


def test_rain_keeps_close_window_and_adds_cooling(rules):
    r = evaluate(snapshot(pty=1), indoor(27), rules, NOW, comfort=ctx(F.HOT))
    assert r.action_code == A.CLOSE_WINDOW
    assert r.secondary_action == A.USE_COOLING
    assert R.PRECIPITATION in r.reason_codes and R.COMFORT_HOT in r.reason_codes
    assert "환기를 권하지 않습니다" in r.message and "냉방을 켜 보세요" in r.message


def test_cold_suppresses_ventilation(rules):
    """Outside 17° and inside 27° ventilates; 추워요 asks for heating instead."""
    assert evaluate(snapshot(), indoor(27), rules, NOW, comfort=ctx()).action_code == A.VENTILATE
    r = evaluate(snapshot(), indoor(27), rules, NOW, comfort=ctx(F.COLD))
    assert r.action_code == A.USE_HEATING


def test_hot_and_ventilation_possible_ventilates(rules):
    r = evaluate(snapshot(), indoor(27), rules, NOW, comfort=ctx(F.HOT))
    assert r.action_code == A.VENTILATE


def test_indoor_unknown_with_comfort_is_hold_when_v01_off(rules):
    off = rules.model_copy(update={"comfort_based_hvac": False})
    r = evaluate(snapshot(), None, off, NOW, comfort=ctx(F.HOT))
    assert r.action_code == A.HOLD_DATA_MISSING
    assert R.INDOOR_STATE_UNKNOWN in r.reason_codes
    assert evaluate(snapshot(), None, off, NOW, comfort=ctx()).action_code == A.CHECK_COMFORT


def test_config_flag_parsed(rules):
    cfg = load_rules(RULES_PATH)
    assert isinstance(cfg.comfort_based_hvac, bool)
    assert cfg.comfort_recent_min > 0
