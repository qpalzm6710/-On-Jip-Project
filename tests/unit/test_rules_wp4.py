"""WP4 quality gates, priority table, configuration and demo integration tests."""

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import yaml
from app.context.builder import build_snapshot
from app.domain.enums import ActionCode as A
from app.domain.enums import (
    DataStatus,
    DemoScenario,
    HeatingType,
    Mode,
    Quality,
    ReasonCode,
    YesNoUnknown,
)
from app.domain.enums import EnvKey as K
from app.domain.env import EnvironmentSnapshot, EnvValue, IndoorReading
from app.domain.recommendation import DemoFlags
from app.domain.regions import Region
from app.providers.fixtures import DemoAirProvider, DemoWeatherProvider, get_scenario
from app.rules.engine import evaluate, load_rules
from pydantic import ValidationError

NOW = datetime(2026, 10, 26, tzinfo=UTC)
RULES_PATH = Path(__file__).resolve().parents[2] / "config/rules_v0.yaml"


@pytest.fixture
def rules():
    return load_rules(RULES_PATH)


@pytest.fixture
def indoor():
    return IndoorReading(
        observation_id=None,
        temperature_c=28,
        source="manual",
        observed_at=NOW,
        entered_at=NOW,
        mode=Mode.LIVE,
        humidity_pct=70,  # D-036: 환기는 집 안 습도를 알 때만 권한다 (온습도계 가구)
    )


@pytest.fixture
def snapshot(rules, indoor):
    data = {
        K.TEMP_C: indoor.temperature_c - rules.ventilate_temp_margin_c,
        K.PTY: 0,
        K.WIND_MS: rules.wind_limit_ms / 2,
        K.PM10_GRADE: rules.air_grade_block_at - 1,
        K.PM25_GRADE: rules.air_grade_block_at - 1,
        K.PM10: 10,
        K.PM25: 5,
        K.HUMIDITY_PCT: 50,
    }
    return EnvironmentSnapshot(
        mode=Mode.LIVE,
        dong_code="test",
        created_at=NOW,
        data_status=DataStatus.OK,
        values={
            k: EnvValue(
                key=k,
                value=v,
                unit="test",
                source="kma" if k in (K.TEMP_C, K.PTY, K.WIND_MS, K.HUMIDITY_PCT) else "airkorea",
                observed_at=NOW,
                fetched_at=NOW,
                quality=Quality.VALID,
                mode=Mode.LIVE,
            )
            for k, v in data.items()
        },
    )


def change(snapshot, key, **updates):
    snapshot.values[key] = snapshot.values[key].model_copy(update=updates)


def test_ventilate_boundary_and_expiry(snapshot, indoor, rules):
    result = evaluate(snapshot, indoor, rules, NOW)
    assert result.action_code == A.VENTILATE
    assert result.reason_codes == [ReasonCode.OUTDOOR_COOLER]
    assert result.withheld == []
    assert result.rule_version == load_rules(RULES_PATH).rule_version
    assert result.valid_until == NOW + timedelta(minutes=rules.recommendation_valid_min)
    assert result.created_at == NOW
    change(snapshot, K.TEMP_C, value=indoor.temperature_c)
    later = evaluate(snapshot, indoor, rules, result.valid_until + timedelta(minutes=1))
    assert later.action_code != A.VENTILATE
    assert later.created_at > result.valid_until
    assert later.valid_until == later.created_at + timedelta(minutes=rules.recommendation_valid_min)


@pytest.mark.parametrize(
    "key,reason",
    [
        (K.PTY, ReasonCode.PRECIPITATION),
        (K.PM10_GRADE, ReasonCode.AIR_QUALITY_BAD),
        (K.PM25_GRADE, ReasonCode.AIR_QUALITY_BAD),
        (K.WIND_MS, ReasonCode.STRONG_WIND),
    ],
)
def test_independent_hazards(snapshot, indoor, rules, key, reason):
    value = (
        1 if key == K.PTY else rules.wind_limit_ms if key == K.WIND_MS else rules.air_grade_block_at
    )
    change(snapshot, key, value=value)
    result = evaluate(snapshot, indoor, rules, NOW)
    assert result.action_code == A.CLOSE_WINDOW
    assert reason in result.reason_codes
    assert result.alternatives
    assert A.VENTILATE in result.withheld


def test_rain_survives_other_missing(snapshot, indoor, rules):
    change(snapshot, K.PTY, value=1)
    change(snapshot, K.PM10_GRADE, quality=Quality.MISSING, value=None)
    result = evaluate(snapshot, indoor, rules, NOW)
    assert result.action_code == A.CLOSE_WINDOW
    assert ReasonCode.REQUIRED_DATA_MISSING in result.reason_codes


@pytest.mark.parametrize("key", [K.TEMP_C, K.PTY, K.WIND_MS, K.PM10_GRADE, K.PM25_GRADE])
@pytest.mark.parametrize(
    "quality", [Quality.MISSING, Quality.STALE, Quality.SUSPECT, Quality.IMPUTED]
)
def test_quality_blocks_ventilation(snapshot, indoor, rules, key, quality):
    change(
        snapshot,
        key,
        quality=quality,
        value=None if quality == Quality.MISSING else snapshot.values[key].value,
    )
    result = evaluate(snapshot, indoor, rules, NOW)
    # QA X1: missing/stale required data is a hold, never KEEP_SETTING.
    assert result.action_code == A.HOLD_DATA_MISSING
    assert result.outcome == "hold"
    assert A.VENTILATE in result.withheld
    expected = (
        ReasonCode.REQUIRED_DATA_STALE
        if quality == Quality.STALE
        else ReasonCode.REQUIRED_DATA_MISSING
    )
    assert expected in result.reason_codes
    group = "AIR" if key in (K.PM10_GRADE, K.PM25_GRADE) else "WEATHER"
    kind = "STALE" if quality == Quality.STALE else "MISSING"
    assert ReasonCode(f"{group}_DATA_{kind}") in result.reason_codes


@pytest.mark.parametrize("quality", [Quality.STALE, Quality.SUSPECT, Quality.IMPUTED])
@pytest.mark.parametrize("key", [K.PTY, K.WIND_MS, K.PM10_GRADE, K.PM25_GRADE])
def test_unconfirmed_hazard_is_not_current(snapshot, indoor, rules, quality, key):
    change(snapshot, key, quality=quality, value=100)
    result = evaluate(snapshot, indoor, rules, NOW)
    assert result.action_code not in (A.CLOSE_WINDOW, A.VENTILATE)


@pytest.mark.parametrize("stale", [False, True])
def test_no_effective_indoor(snapshot, indoor, rules, stale):
    if stale:
        indoor.observed_at = NOW - timedelta(minutes=rules.stale_after_min.indoor_manual + 1)
    result = evaluate(snapshot, indoor if stale else None, rules, NOW)
    assert result.action_code == A.CHECK_COMFORT
    assert (
        ReasonCode.INDOOR_STALE if stale else ReasonCode.INDOOR_STATE_UNKNOWN
    ) in result.reason_codes
    assert A.VENTILATE in result.withheld


def test_keep_and_unknown_region(snapshot, indoor, rules):
    # 실내 28℃ = 주의 임계선. 바깥이 더 시원하지 않으면 [3단계] 필수 냉방이다.
    change(snapshot, K.TEMP_C, value=indoor.temperature_c)
    hot = evaluate(snapshot, indoor, rules, NOW)
    assert hot.action_code == A.USE_COOLING
    assert ReasonCode.COOLING_REQUIRED in hot.reason_codes
    # 환기 하한(26℃) 아래로 내려오면 권할 행동이 없다.
    indoor.temperature_c = rules.ventilate_indoor_min_c - 1
    change(snapshot, K.TEMP_C, value=indoor.temperature_c)
    cool = evaluate(snapshot, indoor, rules, NOW)
    assert cool.action_code == A.KEEP_SETTING
    assert ReasonCode.INDOOR_TOO_COOL_TO_VENT in cool.reason_codes
    change(snapshot, K.TEMP_C, value=0)
    snapshot.dong_code = None
    result = evaluate(snapshot, indoor, rules, NOW)
    assert result.action_code == A.HOLD_DATA_MISSING
    assert ReasonCode.REGION_UNKNOWN in result.reason_codes
    assert A.VENTILATE in result.withheld


@pytest.mark.parametrize(
    "flags", [DemoFlags(), DemoFlags(heat_alert=True), DemoFlags(cold_alert=True)]
)
def test_live_rejects_flags(snapshot, indoor, rules, flags):
    with pytest.raises(ValueError):
        evaluate(snapshot, indoor, rules, NOW, flags)


def test_live_applies_confirmed_heat_rules(snapshot, indoor, rules):
    """D-024: live now decides on temperature. 외기가 차면 환기, 더우면 필수 냉방."""
    change(snapshot, K.TEMP_C, value=-40)
    cool_outside = evaluate(snapshot, indoor, rules, NOW)
    assert cool_outside.action_code == A.VENTILATE
    change(snapshot, K.TEMP_C, value=50)
    hot_outside = evaluate(snapshot, indoor, rules, NOW)
    assert hot_outside.action_code == A.USE_COOLING
    assert ReasonCode.COOLING_REQUIRED in hot_outside.reason_codes
    # 동절기 한파·난방은 확장 기능(Phase 2). 온도만으로 난방을 권하지 않는다.
    assert A.USE_HEATING not in (cool_outside.action_code, hot_outside.action_code)


def test_four_stage_thresholds(snapshot, indoor, rules):
    """확정본 4단계 기준이 실제로 단계별로 갈린다 (D-024)."""
    # [4단계] 위험 임계선: 외기 자료와 무관하게 생명 보호를 먼저 안내한다.
    indoor.temperature_c = rules.heat_guardrail_indoor_c
    change(snapshot, K.PTY, value=1)  # 비가 와도 가드레일이 앞선다
    guardrail = evaluate(snapshot, indoor, rules, NOW)
    assert guardrail.action_code == A.USE_COOLING
    assert ReasonCode.HEAT_RISK_GUARDRAIL in guardrail.reason_codes
    assert A.VENTILATE in guardrail.withheld
    # [2단계] 열기 유입: 실내는 환기 하한 이상인데 바깥이 더 덥다.
    change(snapshot, K.PTY, value=0)
    indoor.temperature_c = rules.ventilate_indoor_min_c
    change(snapshot, K.TEMP_C, value=indoor.temperature_c + rules.heat_ingress_margin_c)
    ingress = evaluate(snapshot, indoor, rules, NOW)
    assert ingress.action_code == A.BLOCK_HEAT
    assert ReasonCode.HEAT_INGRESS in ingress.reason_codes
    assert A.VENTILATE in ingress.withheld


def test_humidity_blocks_golden_time(snapshot, indoor, rules):
    """종전 기준(D-029, 판단 보류를 끈 설정): 실내 습도를 모르면 외기 습도 70% 미만일 때만
    성립한다. 습도 결측도 환기를 권하지 않는다."""
    rules = rules.model_copy(update={"ventilate_requires_indoor_humidity": False})
    indoor.humidity_pct = None
    assert evaluate(snapshot, indoor, rules, NOW).action_code == A.VENTILATE
    change(snapshot, K.HUMIDITY_PCT, value=rules.ventilate_humidity_max_pct)
    assert evaluate(snapshot, indoor, rules, NOW).action_code != A.VENTILATE
    change(snapshot, K.HUMIDITY_PCT, value=None, quality=Quality.MISSING)
    assert evaluate(snapshot, indoor, rules, NOW).action_code != A.VENTILATE


def test_guardrail_never_offers_shelter_any_more(snapshot, indoor, rules):
    """D-046: 무더위쉼터 안내는 뺐다. 냉방기가 없는 가구도 [4단계]에서는 냉방 권고를 받는다."""
    from app.domain.recommendation import ComfortContext

    indoor.temperature_c = rules.heat_guardrail_indoor_c
    ctx = ComfortContext(
        feeling=None, has_cooling=YesNoUnknown.NO, heating_type=HeatingType.UNKNOWN
    )
    result = evaluate(snapshot, indoor, rules, NOW, comfort=ctx)
    # 냉방기가 없는 가구에는 '냉방을 켜 주세요'도 쉼터도 말하지 않는다. 안전 수칙만 준다.
    assert result.action_code == A.HEAT_WARNING
    assert result.secondary_action is None
    assert ReasonCode.HEAT_RISK_GUARDRAIL in result.reason_codes
    assert "냉방을 켜" not in result.title + result.message
    assert "쉼터" not in result.title + result.message
    # 냉방기가 있는 가구는 종전대로 냉방 권고다.
    with_ac = ctx.model_copy(update={"has_cooling": YesNoUnknown.YES})
    assert evaluate(snapshot, indoor, rules, NOW, comfort=with_ac).action_code == A.USE_COOLING


@pytest.mark.parametrize(
    "flag,action", [("heat_alert", A.USE_COOLING), ("cold_alert", A.USE_HEATING)]
)
def test_demo_alert_priority(snapshot, rules, flag, action):
    snapshot.mode = Mode.DEMO
    for key in snapshot.values:
        change(snapshot, key, mode=Mode.DEMO)
    change(snapshot, K.PTY, value=1)
    assert evaluate(snapshot, None, rules, NOW, DemoFlags(**{flag: True})).action_code == action


@pytest.mark.parametrize(
    "field", ["ventilate_temp_margin_c", "wind_limit_ms", "air_grade_block_at"]
)
def test_yaml_changes_decision(tmp_path, snapshot, indoor, rules, field):
    config = yaml.safe_load(RULES_PATH.read_text(encoding="utf-8"))
    config[field] = (
        rules.ventilate_temp_margin_c + 1
        if field == "ventilate_temp_margin_c"
        else snapshot.values[K.WIND_MS].value
        if field == "wind_limit_ms"
        else int(snapshot.values[K.PM10_GRADE].value)
    )
    path = tmp_path / "rules.yaml"
    path.write_text(yaml.safe_dump(config), encoding="utf-8")
    assert evaluate(snapshot, indoor, rules, NOW).action_code == A.VENTILATE
    assert evaluate(snapshot, indoor, load_rules(path), NOW).action_code != A.VENTILATE


def test_invalid_config(tmp_path):
    data = yaml.safe_load(RULES_PATH.read_text(encoding="utf-8"))
    data["recommendation_valid_min"] = 0
    path = tmp_path / "invalid.yaml"
    path.write_text(yaml.safe_dump(data), encoding="utf-8")
    with pytest.raises(ValidationError):
        load_rules(path)


@pytest.mark.parametrize(
    "scenario,action",
    [
        (DemoScenario.VENTILATE_OK, A.VENTILATE),
        (DemoScenario.BLOCK_HEAT, A.BLOCK_HEAT),
        (DemoScenario.COOLING_REQUIRED, A.USE_COOLING),
        (DemoScenario.HEAT_GUARDRAIL, A.USE_COOLING),
        (DemoScenario.RAIN_BLOCK, A.CLOSE_WINDOW),
        (DemoScenario.DUST_BLOCK, A.CLOSE_WINDOW),
        (DemoScenario.HEAT_ALERT, A.USE_COOLING),
        (DemoScenario.COLD_ALERT, A.USE_HEATING),
        (DemoScenario.NO_INDOOR, A.CHECK_COMFORT),
    ],
)
async def test_demo_scenarios_reach_each_stage(rules, scenario, action):
    region = Region(
        dong_code="test",
        sido="경기도",
        sigungu="시험시",
        eupmyeondong="시험동",
        nx=60,
        ny=120,
        lon=127,
        lat=37,
    )
    s = get_scenario(scenario)
    snapshot = await build_snapshot(
        region, Mode.DEMO, DemoWeatherProvider(scenario), DemoAirProvider(scenario), rules, NOW
    )
    indoor = (
        None
        if s.indoor_temp_c is None
        else IndoorReading(
            observation_id=None,
            temperature_c=s.indoor_temp_c,
            source="demo",
            observed_at=NOW,
            entered_at=NOW,
            mode=Mode.DEMO,
            humidity_pct=s.indoor_humidity_pct,
        )
    )
    result = evaluate(snapshot, indoor, rules, NOW, s.flags)
    assert result.action_code == action
    assert snapshot.data_status == DataStatus.OK
    assert snapshot.station.station_name == "시연 측정소"
    assert snapshot.station.mapping_source == snapshot.station.coord_system == "demo"
    for value in snapshot.values.values():
        assert value.mode == Mode.DEMO and value.source == "demo"
        assert value.quality == Quality.VALID
        assert value.observed_at == value.fetched_at == NOW


def test_no_cooling_household_is_never_told_to_cool_anywhere(snapshot, indoor, rules):
    """D-046: 냉방기가 '있어요'가 아닌 가구는 어떤 단계에서도 '냉방을 켜' 안내를 받지 않는다."""
    from app.domain.recommendation import ComfortContext

    for has in (YesNoUnknown.NO, YesNoUnknown.UNKNOWN):
        ctx = ComfortContext(feeling=None, has_cooling=has, heating_type=HeatingType.UNKNOWN)
        for temp in (rules.cooling_required_indoor_c, rules.heat_guardrail_indoor_c + 1):
            indoor.temperature_c = temp
            for pty in (0, 1):  # 비가 오면 창문 닫기 경로
                change(snapshot, K.PTY, value=pty)
                result = evaluate(snapshot, indoor, rules, NOW, comfort=ctx)
                assert "냉방을 켜" not in result.title + result.message, (has, temp, pty)
                assert A.USE_COOLING not in (result.action_code, result.secondary_action)
