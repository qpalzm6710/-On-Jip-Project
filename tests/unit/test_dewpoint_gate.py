"""이슬점 환기 게이트 (DECISIONS D-029).

상대습도는 온도의 함수라 실내·실외 비교에 쓸 수 없다. 실내 습도를 아는 가구는 이슬점으로
비교하고, 모르는 가구는 확정본의 외기 습도 상한을 그대로 쓴다.
"""

from datetime import UTC, datetime
from pathlib import Path

import pytest
from app.domain.enums import ActionCode as A
from app.domain.enums import DataStatus, Mode, Quality, ReasonCode
from app.domain.enums import EnvKey as K
from app.domain.env import EnvironmentSnapshot, EnvValue, IndoorReading
from app.psychro import dew_point_c
from app.rules.engine import evaluate, load_rules

NOW = datetime(2026, 8, 10, 13, 0, tzinfo=UTC)
RULES_PATH = Path(__file__).resolve().parents[2] / "config/rules_v0.yaml"


@pytest.fixture
def rules():
    return load_rules(RULES_PATH)


def reading(temp_c, humidity_pct=None):
    return IndoorReading(
        observation_id=None,
        temperature_c=temp_c,
        source="manual",
        observed_at=NOW,
        entered_at=NOW,
        mode=Mode.LIVE,
        humidity_pct=humidity_pct,
    )


def outdoor(rules, temp_c, humidity_pct):
    data = {
        K.TEMP_C: temp_c,
        K.HUMIDITY_PCT: humidity_pct,
        K.PTY: 0,
        K.WIND_MS: rules.wind_limit_ms / 2,
        K.PM10_GRADE: rules.air_grade_block_at - 1,
        K.PM25_GRADE: rules.air_grade_block_at - 1,
    }
    kma = (K.TEMP_C, K.HUMIDITY_PCT, K.PTY, K.WIND_MS)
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
                source="kma" if k in kma else "airkorea",
                observed_at=NOW,
                fetched_at=NOW,
                quality=Quality.VALID,
                mode=Mode.LIVE,
            )
            for k, v in data.items()
        },
    )


@pytest.mark.parametrize(
    ("temp_c", "rh", "expected"),
    [(25, 88, 22.8), (28, 70, 22.0), (20, 75, 15.4), (27, 60, 18.6)],
)
def test_dew_point_matches_worked_examples(temp_c, rh, expected):
    assert dew_point_c(temp_c, rh) == pytest.approx(expected, abs=0.1)


def test_dew_point_at_saturation_is_air_temperature():
    assert dew_point_c(23.0, 100) == pytest.approx(23.0, abs=1e-9)


@pytest.mark.parametrize("rh", [0, -5, 100.1])
def test_dew_point_rejects_impossible_humidity(rh):
    with pytest.raises(ValueError):
        dew_point_c(25, rh)


def test_cool_dry_night_is_golden_time_despite_high_relative_humidity(rules):
    """외기 20℃/75%, 실내 27℃/60%. 외기 이슬점 15.4℃ < 실내 18.6℃라 열면 시원하고 보송해진다.

    종전 상대습도 게이트(외기 75% ≥ 70%)는 이 골든타임을 막았다.
    """
    snapshot = outdoor(rules, 20, 75)
    assert snapshot.values[K.HUMIDITY_PCT].value >= rules.ventilate_humidity_max_pct
    result = evaluate(snapshot, reading(27, 60), rules, NOW)
    assert result.action_code == A.VENTILATE
    assert ReasonCode.OUTDOOR_COOLER in result.reason_codes
    assert "보송" in result.message


def test_tropical_night_blocks_ventilation_when_outside_is_more_humid(rules):
    """외기 25℃/88%, 실내 28℃/70%. 바깥이 3℃ 시원하지만 이슬점은 더 높아 열면 끈적해진다."""
    result = evaluate(outdoor(rules, 25, 88), reading(28, 70), rules, NOW)
    assert result.action_code != A.VENTILATE


def test_outside_more_humid_blocks_even_below_relative_humidity_limit(rules):
    """외기 26℃/65%는 상한(70%) 아래지만, 실내 28℃/40%보다 수증기가 많아 환기를 권하지 않는다."""
    snapshot = outdoor(rules, 26, 65)
    assert snapshot.values[K.HUMIDITY_PCT].value < rules.ventilate_humidity_max_pct
    blocked = evaluate(snapshot, reading(28, 40), rules, NOW)
    assert blocked.action_code != A.VENTILATE
    # 종전 기준(판단 보류를 끈 설정)에서는 실내 습도를 모르는 가구에 확정본 기준대로 환기를 권했다.
    legacy = rules.model_copy(update={"ventilate_requires_indoor_humidity": False})
    assert evaluate(snapshot, reading(28), legacy, NOW).action_code == A.VENTILATE


def test_unknown_indoor_humidity_keeps_confirmed_relative_humidity_gate(rules):
    """판단 보류를 끈 설정(D-029 종전 기준): 실내 습도를 모르면 확정본 기준(외기 < 70%)을 쓴다."""
    legacy = rules.model_copy(update={"ventilate_requires_indoor_humidity": False})
    assert evaluate(outdoor(rules, 20, 75), reading(27), legacy, NOW).action_code != A.VENTILATE
    assert evaluate(outdoor(rules, 20, 55), reading(27), legacy, NOW).action_code == A.VENTILATE


def test_unknown_indoor_humidity_holds_window_decision(rules):
    """D-036: 집 안 습도를 모르면(룸콘·에어컨 표시 온도만 입력) 바깥이 건조해 보여도
    환기를 권하지 않고 '습도를 몰라 판단 보류' 사유를 남긴다. 습도를 추정하지 않는다."""
    assert rules.ventilate_requires_indoor_humidity is True
    snapshot = outdoor(rules, 20, 55)
    held = evaluate(snapshot, reading(27), rules, NOW)
    assert held.action_code != A.VENTILATE
    assert ReasonCode.INDOOR_HUMIDITY_UNKNOWN in held.reason_codes
    # 같은 외기에서 온습도계로 습도를 넣으면 이슬점으로 판단한다.
    assert evaluate(snapshot, reading(27, 60), rules, NOW).action_code == A.VENTILATE


def test_dew_point_margin_is_a_boundary(rules):
    """외기 이슬점이 실내 이슬점 − margin 이하일 때만 성립한다(경계 포함)."""
    indoor = reading(28, 60)
    limit = dew_point_c(28, 60) - rules.ventilate_dewpoint_margin_c
    temp_c = 28 - rules.ventilate_temp_margin_c - 1

    def rh_for(dew_c):
        lo, hi = 1.0, 100.0
        for _ in range(60):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if dew_point_c(temp_c, mid) < dew_c else (lo, mid)
        return lo

    drier = evaluate(outdoor(rules, temp_c, rh_for(limit - 0.2)), indoor, rules, NOW)
    wetter = evaluate(outdoor(rules, temp_c, rh_for(limit + 0.2)), indoor, rules, NOW)
    assert drier.action_code == A.VENTILATE
    assert wetter.action_code != A.VENTILATE


def test_drier_outside_still_needs_the_temperature_margin(rules):
    """바깥이 더 건조해도 충분히 시원하지 않으면 [1단계]는 성립하지 않는다."""
    result = evaluate(outdoor(rules, 26, 30), reading(27, 60), rules, NOW)
    assert result.action_code != A.VENTILATE


def test_missing_outdoor_humidity_never_recommends_ventilation(rules):
    """외기 습도가 없으면 실내 습도를 알아도 환기를 권하지 않는다(결측을 '좋음'으로 보지 않는다)."""
    snapshot = outdoor(rules, 20, 55)
    snapshot.values[K.HUMIDITY_PCT] = snapshot.values[K.HUMIDITY_PCT].model_copy(
        update={"value": None, "quality": Quality.MISSING}
    )
    assert evaluate(snapshot, reading(27, 60), rules, NOW).action_code != A.VENTILATE


def test_guardrail_ignores_humidity(rules):
    """[4단계]는 실내 온도만으로 성립한다. 바깥이 시원하고 건조해도 생명 보호가 먼저다."""
    result = evaluate(
        outdoor(rules, 20, 40), reading(rules.heat_guardrail_indoor_c, 60), rules, NOW
    )
    assert ReasonCode.HEAT_RISK_GUARDRAIL in result.reason_codes
    assert A.VENTILATE in result.withheld
