"""D-058: 한전 「주택용 사용량별 요금표」와 요금계산기 출력으로 계산 방식을 대조한다.

요금표(2023-05-16 기준)는 전력산업기반기금이 3.7%이던 때의 것이다. 요율만 그때 값으로 바꿔
1~1,000kWh 전 구간(저압·고압 × 하계·기타계절, 4,000행)의 항목별 금액이 원 단위까지 같은지 본다.
"""

import json
from pathlib import Path

import pytest
from app.report import load_report_config

ROOT = Path(__file__).resolve().parents[2]
TABLE = json.loads(
    (ROOT / "data" / "fixtures" / "kepco" / "usage_table_2023-05-16.json").read_text(
        encoding="utf-8"
    )
)


@pytest.fixture(scope="module")
def tariff_2023():
    tariff = load_report_config(ROOT / "config" / "report_v1.yaml").kepco
    return tariff.model_copy(
        update={
            "fund_rate": TABLE["fund_rate"],
            "climate_won_per_kwh": TABLE["climate_won_per_kwh"],
            "fuel_adj_won_per_kwh": TABLE["fuel_adj_won_per_kwh"],
        }
    )


@pytest.mark.parametrize("contract", ["low_voltage", "high_voltage"])
@pytest.mark.parametrize(("season", "month"), [("other", 11), ("summer", 8)])
def test_every_row_of_the_official_table(tariff_2023, contract, season, month):
    rows = TABLE[contract][season]
    assert len(rows) == 1000
    for kwh, base, energy, charge, vat, fund, bill in rows:
        got = tariff_2023.breakdown(kwh, [(month, 30)], contract=contract)
        expected = dict(base=base, energy=energy, charge=charge, vat=vat, fund=fund, bill=bill)
        assert {k: got[k] for k in expected} == expected, (contract, season, kwh)


def test_current_rates_differ_only_by_the_fund_rate(tariff_2023):
    """지금 설정(2026-06-01 요금표)은 기금률만 2.7%다. 전기요금계와 부가세는 요금표와 같다."""
    tariff = load_report_config(ROOT / "config" / "report_v1.yaml").kepco
    assert tariff.fund_rate == 0.027
    for contract in ("low_voltage", "high_voltage"):
        for kwh, _base, _energy, charge, vat, _fund, _bill in TABLE[contract]["summer"][::37]:
            got = tariff.breakdown(kwh, [(8, 31)], contract=contract)
            assert (got["charge"], got["vat"]) == (charge, vat)
            assert got["fund"] == int(charge * 0.027 / 10) * 10


def test_proration_follows_the_calculator_printout(tariff_2023):
    """요금계산기 출력(주택용 저압 250kWh, 6월 15일~7월 14일)의 계산 과정.

    기타계절 16일: 133kWh → 1단계 107kWh(200kWh × 16/30), 2단계 26kWh, 기본요금 2단계 × 16/30
    하계 14일:     117kWh → 1단계 117kWh,                         기본요금 1단계 × 14/30
    (출력물의 금액 칸은 비어 있어, 과정만 확인하고 금액은 요금표 단가로 계산했다.)
    """
    got = tariff_2023.breakdown(250, [(6, 16), (7, 14)], contract="low_voltage")
    assert got["energy"] == int(107 * 120.0 + 26 * 214.6 + 117 * 120.0)  # 32,459원
    assert got["base"] == int(1600 * 16 / 30) + int(910 * 14 / 30)  # 853 + 424
    assert got["climate"] == 2250 and got["fuel"] == 1250


def test_welfare_discount_is_taken_before_vat_and_fund(tariff_2023):
    """요금계산기 출력: 전기요금계 = 기본요금 + 전력량요금 − 복지할인, 그 뒤에 부가세·기금."""
    plain = tariff_2023.breakdown(250, [(8, 31)], contract="low_voltage")
    cut = tariff_2023.breakdown(250, [(8, 31)], contract="low_voltage", discount_won=20000)
    assert cut["charge"] == plain["charge"] - 20000
    assert cut["vat"] == int(cut["charge"] * 0.1 + 0.5)
    assert (cut["base"], cut["energy"]) == (plain["base"], plain["energy"])
