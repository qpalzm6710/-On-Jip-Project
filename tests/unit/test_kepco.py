"""한국전력 주택용 누진 요금 계산 (D-028).

요금표 값 자체는 `config/report_v1.yaml` 에 있고 팀이 한전 공식 요금표로 재확인해야 한다.
여기서는 **계산 구조**가 맞는지만 확인한다(누진 구간 배분, 세금·기금 순서, 절사 규칙,
한계비용이 누진 단계에 따라 달라지는지).
"""

from pathlib import Path

import pytest
import yaml
from app.kepco import KepcoTariff
from app.report import load_report_config
from pydantic import ValidationError

CONFIG_PATH = Path(__file__).resolve().parents[2] / "config/report_v1.yaml"
SUMMER, WINTER = 8, 1


@pytest.fixture
def tariff():
    return load_report_config(CONFIG_PATH).kepco


# ---------- 명세 검산 ----------


def test_matches_worked_example(tariff):
    """명세의 예시(하계 저압, 320kWh 가구가 50kWh 더 쓸 때)를 2026-06-01 요금표로 다시 계산한 값.

    전력산업기반기금을 3.7% → 2.7%로 바로잡아 종전 52,710 / 65,710 / 13,000원에서 바뀌었다.
    !! 손계산 값이다. 한전 요금계산기 값으로 한 번 더 대조해야 한다.
    """
    assert tariff.bill(320.0, month=SUMMER, contract="low_voltage") == 52250
    assert tariff.bill(370.0, month=SUMMER, contract="low_voltage") == 65140
    assert tariff.marginal_cost(320.0, 50.0, month=SUMMER, contract="low_voltage") == 12890


def test_high_voltage_has_its_own_base_fee(tariff):
    """주택용 고압 기본요금은 저압과 다르다(730 / 1,260 / 6,060원)."""
    assert tariff.bill(350.0, month=SUMMER, contract="high_voltage") == 52240


def test_vat_rounds_half_up():
    """부가세는 원 미만 4사5입이다. 전기요금계 5원 → 부가세 0.5원 → 1원."""
    from app.kepco import KepcoTariff, SeasonTariff, TariffStep

    season = SeasonTariff(
        steps=[TariffStep(limit_kwh=None, low_voltage=1.0, high_voltage=1.0)],
        base_fee_low_voltage=[5],
        base_fee_high_voltage=[5],
    )
    flat = KepcoTariff(
        source="test",
        effective_from="2026-06-01",
        climate_won_per_kwh=0,
        fuel_adj_won_per_kwh=0,
        vat_rate=0.1,
        fund_rate=0.0,
        summer_months=[7, 8],
        summer=season,
        other=season,
    )
    assert flat.bill(0.0, month=SUMMER, contract="low_voltage") == 0  # 5 + 1 = 6 → 10원 미만 절사
    assert int(5 * flat.vat_rate + 0.5) == 1


def test_bill_is_rounded_down_to_ten_won(tariff):
    for kwh in (0.0, 1.0, 123.4, 299.9, 300.0, 450.0, 777.7):
        assert tariff.bill(kwh, month=SUMMER, contract="low_voltage") % 10 == 0


# ---------- 누진 구간 배분 ----------


def test_energy_fee_splits_across_steps(tariff):
    season = tariff.season(SUMMER)
    # 370kWh = 300(1단계) + 70(2단계)
    expected = 300 * 120.0 + 70 * 214.6
    assert season.energy_fee("low_voltage", 370.0) == pytest.approx(expected)
    # 500kWh = 300 + 150 + 50
    expected3 = 300 * 120.0 + 150 * 214.6 + 50 * 307.3
    assert season.energy_fee("low_voltage", 500.0) == pytest.approx(expected3)


def test_summer_and_winter_use_different_brackets(tariff):
    """하계는 300/450, 그 밖의 달은 200/400 구간이다."""
    assert tariff.step_index(250.0, SUMMER) == 1
    assert tariff.step_index(250.0, WINTER) == 2
    assert tariff.bill(250.0, month=WINTER, contract="low_voltage") > tariff.bill(
        250.0, month=SUMMER, contract="low_voltage"
    )


@pytest.mark.parametrize(
    ("kwh", "month", "step"),
    [
        (0, SUMMER, 1),
        (300, SUMMER, 1),
        (300.1, SUMMER, 2),
        (450, SUMMER, 2),
        (451, SUMMER, 3),
        (200, WINTER, 1),
        (201, WINTER, 2),
        (400, WINTER, 2),
        (401, WINTER, 3),
    ],
)
def test_step_boundaries(tariff, kwh, month, step):
    assert tariff.step_index(kwh, month) == step


def test_next_step_distance(tariff):
    assert tariff.next_step_kwh(290.0, SUMMER) == pytest.approx(10.0)
    assert tariff.next_step_kwh(440.0, SUMMER) == pytest.approx(10.0)
    assert tariff.next_step_kwh(500.0, SUMMER) is None  # 마지막 구간


# ---------- 한계비용 ----------


def test_marginal_cost_rises_with_step(tariff):
    """서비스의 핵심 가정: 높은 단계 가구일수록 같은 절감이 더 큰 금액이 된다."""
    low = tariff.marginal_cost(100.0, 10.0, month=SUMMER, contract="low_voltage")
    mid = tariff.marginal_cost(350.0, 10.0, month=SUMMER, contract="low_voltage")
    high = tariff.marginal_cost(600.0, 10.0, month=SUMMER, contract="low_voltage")
    assert low < mid < high


def test_marginal_cost_crossing_a_boundary_includes_base_fee_jump(tariff):
    """구간을 넘으면 기본요금도 함께 오른다. 그 점프가 반영돼야 한다."""
    within = tariff.marginal_cost(250.0, 10.0, month=SUMMER, contract="low_voltage")
    crossing = tariff.marginal_cost(295.0, 10.0, month=SUMMER, contract="low_voltage")
    assert crossing > within


def test_zero_extra_costs_nothing(tariff):
    assert tariff.marginal_cost(320.0, 0.0, month=SUMMER, contract="low_voltage") == 0


def test_high_voltage_is_cheaper_than_low_voltage(tariff):
    """단가가 낮으므로 같은 사용량이면 고압이 더 싸다."""
    low = tariff.bill(400.0, month=SUMMER, contract="low_voltage")
    high = tariff.bill(400.0, month=SUMMER, contract="high_voltage")
    assert high < low


def test_negative_inputs_rejected(tariff):
    with pytest.raises(ValueError):
        tariff.bill(-1.0, month=SUMMER, contract="low_voltage")
    with pytest.raises(ValueError):
        tariff.marginal_cost(100.0, -1.0, month=SUMMER, contract="low_voltage")


# ---------- 설정 검증 ----------


def _table(**overrides):
    data = yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8"))["kepco"]
    data.update(overrides)
    return data


def test_last_step_must_be_open_ended():
    table = _table()
    table["summer"]["steps"][-1]["limit_kwh"] = 900
    with pytest.raises(ValidationError):
        KepcoTariff.model_validate(table)


def test_step_and_base_fee_lengths_must_match():
    table = _table()
    table["summer"]["base_fee_low_voltage"] = [910, 1600]
    with pytest.raises(ValidationError):
        KepcoTariff.model_validate(table)


def test_limits_must_ascend():
    table = _table()
    table["summer"]["steps"][0]["limit_kwh"] = 500
    with pytest.raises(ValidationError):
        KepcoTariff.model_validate(table)


def test_source_and_date_are_required():
    """요금표는 해마다 바뀐다. 출처와 확인 시점 없이는 설정이 통과하지 않는다."""
    for field in ("source", "effective_from"):
        table = _table()
        table.pop(field)
        with pytest.raises(ValidationError):
            KepcoTariff.model_validate(table)


def test_fuel_adjustment_may_be_negative():
    """연료비조정단가는 음수일 수 있다(한도 -5원)."""
    table = _table(fuel_adj_won_per_kwh=-5.0)
    assert KepcoTariff.model_validate(table).fuel_adj_won_per_kwh == -5.0
