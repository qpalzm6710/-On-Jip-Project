"""체감형 '안심·절약 기록' 리포트 집계 (D-026).

세 가지 체감 지표가 가구 자신의 응답 기록에서만 계산되는지, 그리고 근거가 확정되지 않은
요금 환산을 지어내지 않는지 확인한다.
"""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
import yaml
from app.db.models import ActionEvent, Base, ComfortFeedback, Household, RecommendationRow
from app.report import build_report, load_report_config
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

CONFIG_PATH = Path(__file__).resolve().parents[2] / "config/report_v1.yaml"
NOW = datetime(2026, 8, 20, 3, 0, tzinfo=UTC)


@pytest.fixture
def config():
    return load_report_config(CONFIG_PATH)


@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine)
    with sessions() as session:
        yield session
    engine.dispose()


@pytest.fixture
def household(db):
    row = Household(
        id="H-1",
        mode="live",
        dong_code="4111574000",
        has_cooling="yes",
        heating_type="unknown",
        housing_type="unknown",
        created_at=NOW,
        updated_at=NOW,
    )
    db.add(row)
    db.commit()
    return row


def add_answered(db, household, action_code, *, response="done", at=None, mode=None):
    """권고 한 건과 그에 대한 응답 한 건을 넣는다."""
    rec_id = str(uuid4())
    at = at or NOW
    db.add(
        RecommendationRow(
            id=rec_id,
            household_id=household.id,
            mode=mode or household.mode,
            snapshot_id=str(uuid4()),
            indoor_observation_id=None,
            indoor_json=None,
            action_code=action_code,
            outcome="advice",
            secondary_action=None,
            reason_codes=[],
            title="t",
            message="m",
            alternatives=[],
            withheld=[],
            data_status="ok",
            rule_version="rules-test",
            model_version=None,
            demo_scenario=None,
            created_at=at,
            valid_until=at + timedelta(hours=1),
        )
    )
    db.add(
        ActionEvent(
            id=str(uuid4()),
            household_id=household.id,
            recommendation_id=rec_id,
            mode=mode or household.mode,
            response=response,
            reason=None,
            idempotency_key=str(uuid4()),
            created_at=at,
        )
    )
    db.commit()
    return rec_id


def add_comfort(db, household, feeling, at=None):
    db.add(
        ComfortFeedback(
            id=str(uuid4()),
            household_id=household.id,
            recommendation_id=None,
            mode=household.mode,
            feeling=feeling,
            idempotency_key=str(uuid4()),
            created_at=at or NOW,
        )
    )
    db.commit()


# ---------- [1] 비용 체감 ----------


def test_ventilation_done_counts_saved_time(db, household, config):
    for _ in range(3):
        add_answered(db, household, "VENTILATE")
    report = build_report(db, household, config, NOW)
    assert report.ventilation_done_count == 3
    assert report.saved_cooling_minutes == 3 * config.saved_minutes_per_ventilation


def test_difficult_answer_is_not_counted_as_saving(db, household, config):
    add_answered(db, household, "VENTILATE", response="difficult")
    add_answered(db, household, "VENTILATE", response="later")
    report = build_report(db, household, config, NOW)
    assert report.ventilation_done_count == 0 and report.saved_cooling_minutes == 0


def test_cooling_action_is_not_counted_as_saving(db, household, config):
    add_answered(db, household, "USE_COOLING")
    assert build_report(db, household, config, NOW).ventilation_done_count == 0


# ---------- 요금 환산: 근거 없으면 지어내지 않는다 ----------


def test_tariff_unconfirmed_leaves_won_empty(db, household, config):
    """근거가 비면 금액을 0으로 단정하지 않고 비운다. 시간은 그대로 보여 준다."""
    unconfirmed = config.model_copy(
        update={"tariff_confirmed": False, "cooling_power_w": None, "monthly_baseline_kwh": None}
    )
    add_answered(db, household, "VENTILATE")
    report = build_report(db, household, unconfirmed, NOW)
    assert report.tariff_confirmed is False
    assert report.saved_won is None and report.saved_kwh is None
    assert report.saved_cooling_minutes > 0


def test_shipped_config_is_confirmed_and_produces_an_amount(db, household, config):
    """D-028: 배포 설정은 세 값이 채워져 금액이 나온다."""
    assert config.tariff_confirmed is True
    assert config.cooling_power_w and config.monthly_baseline_kwh
    assert config.contract_type == "low_voltage"
    add_answered(db, household, "VENTILATE")
    report = build_report(db, household, config, NOW)
    assert report.saved_won is not None and report.saved_won > 0
    assert report.saved_kwh == pytest.approx(config.cooling_power_w / 1000, abs=0.01)


def test_tariff_confirmed_computes_marginal_cost(db, household, config):
    """누진 한계비용으로 계산한다 (D-028). NOW 는 8월이라 하계 구간이다."""
    confirmed = config.model_copy(
        update={
            "tariff_confirmed": True,
            "cooling_power_w": 1000.0,
            "monthly_baseline_kwh": 320.0,
        }
    )
    for _ in range(2):
        add_answered(db, household, "VENTILATE")
    report = build_report(db, household, confirmed, NOW)
    # 2회 x 60분 = 2시간, 1000W -> 2kWh
    assert report.saved_kwh == 2.0 and report.tariff_confirmed is True
    expected = confirmed.kepco.marginal_cost(320.0, 2.0, month=8, contract="low_voltage")
    assert report.saved_won == expected > 0


def test_progressive_step_changes_saving(config):
    """같은 1kWh라도 가구가 몇 단계에 있느냐에 따라 절감액이 다르다 (누진 구조)."""
    t = config.kepco
    step2 = t.marginal_cost(320.0, 1.0, month=8, contract="low_voltage")
    step3 = t.marginal_cost(500.0, 1.0, month=8, contract="low_voltage")
    assert step3 > step2 > 0


def test_confirmed_tariff_requires_both_numbers(tmp_path):
    data = yaml.safe_load(CONFIG_PATH.read_text(encoding="utf-8"))
    data["tariff_confirmed"] = True
    data["cooling_power_w"] = None  # 소비전력·월 사용량이 비어 있는 채로
    data["monthly_baseline_kwh"] = None
    path = tmp_path / "report.yaml"
    path.write_text(yaml.safe_dump(data), encoding="utf-8")
    with pytest.raises(ValidationError):
        load_report_config(path)


# ---------- [2] 건강 체감 ----------


def test_cooling_and_shelter_count_as_protected_time(db, household, config):
    add_answered(db, household, "USE_COOLING")
    add_answered(db, household, "GO_SHELTER")
    report = build_report(db, household, config, NOW)
    assert report.protective_done_count == 2
    assert report.protected_minutes == 2 * config.protected_minutes_per_action


def test_ventilation_is_not_protected_time(db, household, config):
    add_answered(db, household, "VENTILATE")
    assert build_report(db, household, config, NOW).protected_minutes == 0


# ---------- [3] 쾌적 체감 ----------


def test_comfort_rate_and_hot_to_ok_transitions(db, household, config):
    for i, feeling in enumerate(["hot", "ok", "hot", "hot", "ok", "cold"]):
        add_comfort(db, household, feeling, at=NOW - timedelta(hours=10 - i))
    report = build_report(db, household, config, NOW)
    assert report.comfort_total == 6
    assert report.comfort_ok_count == 2
    assert report.comfort_ok_rate == pytest.approx(2 / 6)
    assert report.hot_to_ok_count == 2  # hot->ok 가 두 번


def test_no_comfort_answer_is_none_not_zero_percent(db, household, config):
    """응답이 없으면 쾌적도 0%로 단정하지 않는다 (결측을 값으로 바꾸지 않는다)."""
    report = build_report(db, household, config, NOW)
    assert report.comfort_total == 0 and report.comfort_ok_rate is None


# ---------- 범위 ----------


def test_older_than_period_is_excluded(db, household, config):
    add_answered(db, household, "VENTILATE", at=NOW - timedelta(days=config.period_days + 1))
    add_comfort(db, household, "ok", at=NOW - timedelta(days=config.period_days + 1))
    report = build_report(db, household, config, NOW)
    assert report.ventilation_done_count == 0 and report.comfort_total == 0


def test_other_mode_is_excluded(db, household, config):
    add_answered(db, household, "VENTILATE", mode="demo")
    assert build_report(db, household, config, NOW).ventilation_done_count == 0


def test_other_household_is_excluded(db, household, config):
    other = Household(
        id="H-2",
        mode="live",
        dong_code="4111574000",
        has_cooling="yes",
        heating_type="unknown",
        housing_type="unknown",
        created_at=NOW,
        updated_at=NOW,
    )
    db.add(other)
    db.commit()
    add_answered(db, other, "VENTILATE")
    add_comfort(db, other, "ok")
    report = build_report(db, household, config, NOW)
    assert report.ventilation_done_count == 0 and report.comfort_total == 0


def test_report_version_is_reported(db, household, config):
    assert build_report(db, household, config, NOW).report_version == config.report_version


# ---------- D-030 가구별 요금 입력 ----------


def set_inputs(db, household, **values):
    for key, value in values.items():
        setattr(household, key, value)
    db.commit()


def test_basis_is_assumed_when_household_gave_nothing(db, household, config):
    add_answered(db, household, "VENTILATE")
    report = build_report(db, household, config, NOW)
    assert report.tariff_basis == "assumed"
    assert report.saved_won == config.kepco.marginal_cost(
        config.monthly_baseline_kwh,
        config.cooling_power_w * config.saved_minutes_per_ventilation / 60 / 1000,
        month=NOW.month,
        contract=config.contract_type,
    )


def test_household_inputs_replace_assumed_values(db, household, config):
    """월 사용량과 소비전력을 입력한 가구는 그 값으로 계산한다(하계 3단계·스탠드형)."""
    set_inputs(db, household, monthly_usage_kwh=500, cooling_power_w=1200)
    for _ in range(10):
        add_answered(db, household, "VENTILATE")
    report = build_report(db, household, config, NOW)
    saved_kwh = 1200 * (10 * config.saved_minutes_per_ventilation / 60) / 1000
    assert report.tariff_basis == "household"
    assert report.saved_kwh == round(saved_kwh, 2)
    assert report.saved_won == config.kepco.marginal_cost(
        500, saved_kwh, month=NOW.month, contract=config.contract_type
    )
    # 같은 실천 횟수라도 가정값(1단계·600W)으로 계산한 금액보다 훨씬 크다.
    set_inputs(db, household, monthly_usage_kwh=None, cooling_power_w=None)
    assert report.saved_won > 3 * build_report(db, household, config, NOW).saved_won


@pytest.mark.parametrize(
    "inputs", [{"monthly_usage_kwh": 350}, {"cooling_power_w": 900}], ids=["usage", "power"]
)
def test_one_input_is_partial_and_the_other_stays_assumed(db, household, config, inputs):
    set_inputs(db, household, **inputs)
    add_answered(db, household, "VENTILATE")
    report = build_report(db, household, config, NOW)
    power = inputs.get("cooling_power_w", config.cooling_power_w)
    usage = inputs.get("monthly_usage_kwh", config.monthly_baseline_kwh)
    assert report.tariff_basis == "partial"
    assert report.saved_won == config.kepco.marginal_cost(
        usage,
        power * config.saved_minutes_per_ventilation / 60 / 1000,
        month=NOW.month,
        contract=config.contract_type,
    )


def test_household_contract_type_is_used(db, household, config):
    set_inputs(db, household, monthly_usage_kwh=500, cooling_power_w=1200)
    for _ in range(10):
        add_answered(db, household, "VENTILATE")
    low = build_report(db, household, config, NOW).saved_won
    set_inputs(db, household, contract_type="high_voltage")
    high = build_report(db, household, config, NOW)
    assert high.saved_won == config.kepco.marginal_cost(
        500, 12.0, month=NOW.month, contract="high_voltage"
    )
    assert high.saved_won < low  # 고압 단가가 더 낮다
    # 계약 종류만 입력한 것은 '가구 기준'으로 치지 않는다. 금액을 좌우하는 두 값이 기준이다.
    set_inputs(db, household, monthly_usage_kwh=None, cooling_power_w=None)
    assert build_report(db, household, config, NOW).tariff_basis == "assumed"


def test_household_inputs_do_not_unlock_an_unconfirmed_tariff(db, household, config):
    """요금표 자체가 확정되지 않았으면 가구가 값을 입력해도 금액을 지어내지 않는다."""
    unconfirmed = config.model_copy(update={"tariff_confirmed": False})
    set_inputs(db, household, monthly_usage_kwh=500, cooling_power_w=1200)
    add_answered(db, household, "VENTILATE")
    report = build_report(db, household, unconfirmed, NOW)
    assert report.saved_won is None and report.saved_kwh is None
    assert report.tariff_basis is None


# ---------- D-042 요금 달은 한국 날짜 기준 ----------


@pytest.mark.parametrize(
    ("now", "kst_month"),
    [
        (datetime(2026, 8, 31, 15, 30, tzinfo=UTC), 9),  # 한국 9월 1일 00:30 (UTC로는 8월)
        (datetime(2026, 6, 30, 15, 30, tzinfo=UTC), 7),  # 한국 7월 1일 00:30 (UTC로는 6월)
        (datetime(2026, 8, 20, 3, 0, tzinfo=UTC), 8),
    ],
)
def test_tariff_month_follows_korean_calendar(db, household, config, monkeypatch, now, kst_month):
    assert config.tariff_confirmed
    months = []
    original = type(config.kepco).marginal_cost

    def spy(self, *args, month, **kwargs):
        months.append(month)
        return original(self, *args, month=month, **kwargs)

    monkeypatch.setattr(type(config.kepco), "marginal_cost", spy)
    add_answered(db, household, "VENTILATE", at=now)
    build_report(db, household, config, now)
    assert months == [kst_month]
