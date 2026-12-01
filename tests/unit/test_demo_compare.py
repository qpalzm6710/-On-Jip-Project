"""D-076: '같은 날씨, 다른 처방' 비교 시연은 실제 서비스의 예측식·기준·판단 엔진을 그대로 쓴다.

판단을 이 시연이 따로 정하지 않는다는 것을 확인하려고, 실제 설정(config/rules_v0.yaml)으로 돌리고
설정을 바꾸면 결과도 따라 바뀌는지 본다.
"""

import json
from pathlib import Path

import pytest
from app.indoor_model import HourInput, IndoorModel
from app.routers.demo import COMPARE_HOURS, build_demo_compare
from app.rules.engine import load_rules
from fastapi import HTTPException

ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ROOT / "data" / "reference" / "indoor_model"


@pytest.fixture(scope="module")
def model_and_history():
    model = IndoorModel(MODEL_DIR / "model.json", MODEL_DIR / "solar_table.json")
    raw = json.loads((MODEL_DIR / "demo_history_2026.json").read_text(encoding="utf-8"))
    return model, [HourInput(*row) for row in raw["hours"]]


@pytest.fixture
def rules():
    return load_rules(ROOT / "config" / "rules_v0.yaml")


def actions(result):
    return {h.key: h.action_code.value for h in result.houses}


def test_evening_prescriptions_differ_under_the_real_rules(model_and_history, rules):
    model, history = model_and_history
    result = build_demo_compare(model, history, rules, hour=17)
    a, b = result.houses
    # 더 더운 A집은 바깥이 충분히 시원해 창문 환기를 권하고, B집은 오차·여유를 빼면 차이가 모자라
    # 환기를 권하지 않고 체감을 묻는다(틀리더라도 권하지 않는 쪽, D-051·D-067).
    assert actions(result) == {"A": "VENTILATE", "B": "CHECK_COMFORT"}
    assert result.sample is True and result.rule_version == rules.rule_version
    assert b.relative_cooler_than_a_c is not None and b.relative_cooler_than_a_c > 2
    # 두 집 모두 추정이 냉방 기준 이상이라 '한 번 재 주세요'를 함께 보인다(D-063).
    assert a.measure_suggested and b.measure_suggested
    assert "가정값" in result.assumption_note and "65%" in result.assumption_note
    # 왜 갈렸는지: A집은 낮게 잡아도 바깥보다 덥고, B집은 차이가 추정 범위 안이다.
    assert "창문 환기가 도움" in a.temperature_basis
    assert "추정만으로" in b.temperature_basis  # 바깥 28.9℃가 B집 추정 범위(28.5~) 안


def test_midday_heat_is_not_judged_from_the_estimate_alone(model_and_history, rules):
    model, history = model_and_history
    result = build_demo_compare(model, history, rules, hour=14)
    assert "VENTILATE" not in actions(result).values()


def test_decisions_follow_the_config_not_the_demo_code(model_and_history, rules):
    """설정의 추정 여유를 없애면 B집도 밤에는 환기를 권한다. 판단이 코드에 박혀 있지 않다는 뜻."""
    model, history = model_and_history
    night = build_demo_compare(model, history, rules, hour=21)
    assert actions(night)["B"] != "VENTILATE"
    # 낮게 잡은 값이 바깥보다 조금만 덥다
    assert "권하지 않는 쪽" in night.houses[1].temperature_basis
    loose = rules.model_copy(
        update={"indoor_estimate": rules.indoor_estimate.model_copy(update={"extra_margin_c": 0})}
    )
    assert actions(build_demo_compare(model, history, loose, hour=21))["B"] == "VENTILATE"


def test_only_the_listed_hours_are_offered(model_and_history, rules):
    model, history = model_and_history
    assert build_demo_compare(model, history, rules, hour=17).available_hours == list(COMPARE_HOURS)
    with pytest.raises(HTTPException) as error:
        build_demo_compare(model, history, rules, hour=3)
    assert error.value.status_code == 422
