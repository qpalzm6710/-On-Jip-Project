"""D-053: 사용 기간(검침일), 일할 계산, 복지할인, 요금 → 사용량 역산."""

from datetime import date
from pathlib import Path

import pytest
from app.kepco import billing_period, month_parts
from app.report import load_report_config

CONFIG_PATH = Path(__file__).resolve().parents[2] / "config" / "report_v1.yaml"
LOW = "low_voltage"


@pytest.fixture(scope="module")
def tariff():
    return load_report_config(CONFIG_PATH).kepco


# ---------- 사용 기간 ----------


@pytest.mark.parametrize(
    ("meter_day", "today", "start", "end"),
    [
        (None, date(2026, 8, 20), date(2026, 8, 1), date(2026, 8, 31)),  # 모르면 달력의 한 달
        (15, date(2026, 8, 20), date(2026, 8, 15), date(2026, 9, 14)),
        (15, date(2026, 8, 10), date(2026, 7, 15), date(2026, 8, 14)),
        (15, date(2026, 8, 15), date(2026, 8, 15), date(2026, 9, 14)),  # 검침일 당일부터 새 기간
        (1, date(2026, 8, 20), date(2026, 8, 1), date(2026, 8, 31)),
        (31, date(2026, 2, 10), date(2026, 1, 31), date(2026, 2, 27)),  # 2월에는 31일이 없다
        (31, date(2026, 2, 28), date(2026, 2, 28), date(2026, 3, 30)),
        (20, date(2027, 1, 5), date(2026, 12, 20), date(2027, 1, 19)),  # 해를 넘긴다
    ],
)
def test_billing_period(meter_day, today, start, end):
    assert billing_period(meter_day, today) == (start, end)


def test_month_parts():
    assert month_parts(date(2026, 6, 15), date(2026, 7, 14)) == [(6, 16), (7, 14)]
    assert month_parts(date(2026, 8, 1), date(2026, 8, 31)) == [(8, 31)]
    with pytest.raises(ValueError):
        month_parts(date(2026, 8, 2), date(2026, 8, 1))


# ---------- 일할 계산 ----------


def test_single_season_parts_match_the_plain_bill(tariff):
    for kwh in (0, 150, 320, 451, 800):
        assert tariff.bill_for_parts(kwh, [(8, 31)], contract=LOW) == tariff.bill(
            kwh, month=8, contract=LOW
        )
        assert tariff.bill_for_parts(kwh, [(7, 17), (8, 14)], contract=LOW) == tariff.bill(
            kwh, month=7, contract=LOW
        )


def test_proration_lies_between_the_two_seasons(tariff):
    """6월 16일 + 7월 14일. 250kWh 는 6월 기준 2단계, 7월 기준 1단계라 그 사이 금액이 나온다."""
    june = tariff.bill(250, month=6, contract=LOW)
    july = tariff.bill(250, month=7, contract=LOW)
    mixed = tariff.bill_for_parts(250, [(6, 16), (7, 14)], contract=LOW)
    assert july < mixed < june
    # 손계산: 6월분(16/30) 기본 1,600 + 전력량 34,730, 7월분(14/30) 기본 910 + 전력량 30,000
    # = 19,376 + 14,424.67 = 33,800.67, 기후·연료 250×14 = 3,500 → 전기요금계 37,300.67
    # 부가세 3,730, 기금 1,000 → 42,030
    assert mixed == 42030


def test_usage_is_not_double_counted_when_prorated(tariff):
    """200kWh 이하는 두 계절 모두 1단계라 일할 계산을 해도 금액이 같다."""
    assert tariff.bill_for_parts(180, [(6, 10), (7, 20)], contract=LOW) == tariff.bill(
        180, month=6, contract=LOW
    )


# ---------- 복지할인 ----------


def test_discount_reduces_the_bill_and_never_goes_negative(tariff):
    full = tariff.bill_for_parts(250, [(8, 31)], contract=LOW)
    discounted = tariff.bill_for_parts(250, [(8, 31)], contract=LOW, discount_won=16000)
    # 할인은 전기요금계에서 빼므로 부가세·기금도 함께 줄어든다.
    assert full - discounted == pytest.approx(16000 * 1.127, abs=20)
    assert tariff.bill_for_parts(10, [(8, 31)], contract=LOW, discount_won=100000) == 0
    with pytest.raises(ValueError):
        tariff.bill_for_parts(10, [(8, 31)], contract=LOW, discount_won=-1)


# ---------- 요금 → 사용량 ----------


@pytest.mark.parametrize("kwh", [0.0, 12.3, 199.9, 200.1, 300.0, 300.1, 449.9, 777.7])
def test_inverse_recovers_the_usage(tariff, kwh):
    parts = [(8, 31)]
    target = tariff.bill_for_parts(kwh, parts, contract=LOW)
    found = tariff.kwh_for_bill(target, parts, contract=LOW)
    # 청구금액은 10원 단위로 버리므로 같은 금액이 되는 사용량 가운데 가장 큰 값이 나온다.
    assert found >= kwh - 0.05
    assert tariff.bill_for_parts(found, parts, contract=LOW) == target
    assert tariff.bill_for_parts(found + 0.1, parts, contract=LOW) > target


def test_inverse_edges(tariff):
    parts = [(11, 30)]
    assert tariff.kwh_for_bill(500, parts, contract=LOW) is None  # 기본요금보다 적다
    assert tariff.kwh_for_bill(10_000_000, parts, contract=LOW) == 3000.0
    with_discount = tariff.kwh_for_bill(40000, parts, contract=LOW, discount_won=10000)
    assert with_discount > tariff.kwh_for_bill(40000, parts, contract=LOW)
