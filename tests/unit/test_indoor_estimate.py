"""D-051: 추정 실내온도로 보는 환기·열기 차단 판단, 외기 시간 기록, 가구 → 모델 조건."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from app import indoor_estimate as ie
from app.db.models import Base, OutdoorHourly
from app.domain.enums import ActionCode as A
from app.domain.enums import EnvKey as K
from app.domain.enums import Mode
from app.domain.enums import ReasonCode as R
from app.domain.recommendation import ComfortContext
from app.rules.engine import evaluate
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from test_rules_wp4 import NOW, change, indoor, rules, snapshot  # noqa: F401

HOUR = datetime(2026, 8, 5, 12, 0, tzinfo=UTC)  # 한국 시간 8월 5일 21시
GRID = SimpleNamespace(nx=60, ny=121)


def est(value, plus_minus=0.5):
    return ie.IndoorEstimate(value, plus_minus, "NOAC_NIGHTVENT", HOUR)


def outdoor(snapshot, temp, humidity=60.0):  # noqa: F811
    change(snapshot, K.TEMP_C, value=temp)
    change(snapshot, K.HUMIDITY_PCT, value=humidity)


# ---------- 판단 ----------


def test_estimate_ventilates_without_showing_a_number(snapshot, rules):  # noqa: F811
    """추정 31℃(낮은 쪽 27.5℃ = 31 − 오차 0.5 − 여유 3.0), 바깥 24℃ → 환기.

    문구에 추정 온도 숫자가 없다.
    """
    outdoor(snapshot, 24.0)
    result = evaluate(snapshot, None, rules, NOW, estimate=est(31.0))
    assert result.action_code == A.VENTILATE
    assert R.INDOOR_ESTIMATED in result.reason_codes and R.OUTDOOR_COOLER in result.reason_codes
    assert R.INDOOR_STATE_UNKNOWN not in result.reason_codes
    assert A.VENTILATE not in result.withheld
    assert "31" not in result.message and "27.5" not in result.message
    assert "추정" in result.message


def test_uncertainty_margin_is_applied_to_the_safe_side(snapshot, rules):  # noqa: F811
    """추정 29℃는 낮은 쪽이 25.5℃라 환기 시작 온도(26℃)에 못 미친다 → 환기를 권하지 않는다.

    D-067: 모델이 실측보다 덥게 나올 수 있어 여유를 3℃로 넓혔다.
    종전(여유 1℃)에는 환기를 권하던 값이다.
    """
    assert rules.indoor_estimate.extra_margin_c == 3.0
    outdoor(snapshot, 22.0)
    result = evaluate(snapshot, None, rules, NOW, estimate=est(29.0))
    assert result.action_code != A.VENTILATE
    assert R.INDOOR_ESTIMATED not in result.reason_codes


def test_outdoor_must_be_cooler_than_the_low_side(snapshot, rules):  # noqa: F811
    """낮은 쪽 27.5℃에서 1.5℃ 이상 시원해야 한다. 바깥 26.5℃는 모자란다."""
    outdoor(snapshot, 26.5)
    assert evaluate(snapshot, None, rules, NOW, estimate=est(31.0)).action_code != A.VENTILATE


def test_humid_outdoor_air_blocks_estimated_ventilation(snapshot, rules):  # noqa: F811
    """D-058: 바깥 이슬점이 상한(22℃)을 넘으면 권하지 않는다. 24℃·95% 는 이슬점 23.2℃ 다."""
    outdoor(snapshot, 24.0, humidity=95.0)
    assert evaluate(snapshot, None, rules, NOW, estimate=est(31.0)).action_code != A.VENTILATE


def test_high_relative_humidity_alone_does_not_block(snapshot, rules):  # noqa: F811
    """24℃·85% 는 상대습도는 70%를 넘지만 이슬점이 21.3℃ 라 환기를 권한다."""
    outdoor(snapshot, 24.0, humidity=85.0)
    assert evaluate(snapshot, None, rules, NOW, estimate=est(31.0)).action_code == A.VENTILATE


def test_without_a_dewpoint_cap_the_relative_humidity_limit_applies(snapshot, rules):  # noqa: F811
    old = rules.model_copy(update={"ventilate_outdoor_dewpoint_max_c": None})
    outdoor(snapshot, 24.0, humidity=85.0)
    assert evaluate(snapshot, None, old, NOW, estimate=est(31.0)).action_code != A.VENTILATE


@pytest.mark.parametrize("humidity", [None, 0.0, -1.0, 120.0])
def test_unconfirmed_humidity_never_passes(rules, humidity):  # noqa: F811
    from app.rules.engine import outdoor_air_dry_enough

    assert outdoor_air_dry_enough(24.0, humidity, rules) is False
    assert outdoor_air_dry_enough(None, 60.0, rules) is False


# ---------- D-065 바깥 이슬점 단계 (20℃ / 22℃) ----------


def test_dew_tiers(rules):  # noqa: F811
    from app.rules.engine import outdoor_dew_tier

    assert rules.ventilate_outdoor_dewpoint_comfort_c == 20.0
    assert outdoor_dew_tier(24.0, 60.0, rules) == "good"  # 이슬점 15.8℃
    assert outdoor_dew_tier(24.0, 85.0, rules) == "muggy"  # 21.3℃
    assert outdoor_dew_tier(24.0, 95.0, rules) == "humid"  # 23.2℃
    assert outdoor_dew_tier(24.0, None, rules) is None


def test_dry_air_ventilates_without_a_muggy_note(snapshot, rules):  # noqa: F811
    outdoor(snapshot, 24.0, humidity=60.0)
    result = evaluate(snapshot, None, rules, NOW, estimate=est(31.0))
    assert result.action_code == A.VENTILATE
    assert R.OUTDOOR_MUGGY not in result.reason_codes and "꿉꿉" not in result.message


def test_muggy_air_ventilates_with_a_note(snapshot, rules):  # noqa: F811
    """이슬점 20~22℃: 환기는 권하되 꿉꿉할 수 있다고 알린다."""
    outdoor(snapshot, 24.0, humidity=85.0)
    result = evaluate(snapshot, None, rules, NOW, estimate=est(31.0))
    assert result.action_code == A.VENTILATE
    assert R.OUTDOOR_MUGGY in result.reason_codes and "꿉꿉할 수 있어요" in result.message
    assert any("제습이나 냉방" in line for line in result.alternatives)


def test_humid_air_points_to_dehumidifying_instead(snapshot, rules):  # noqa: F811
    """이슬점 22℃ 초과: 환기를 권하지 않고 '환기보다 제습이나 냉방'을 알린다.

    냉방을 권고하지는 않는다.
    """
    outdoor(snapshot, 24.0, humidity=95.0)
    result = evaluate(snapshot, None, rules, NOW, estimate=est(31.0))
    assert result.action_code == A.KEEP_SETTING  # 추정으로는 냉방 권고(USE_COOLING)를 만들지 않는다
    assert R.OUTDOOR_HUMID in result.reason_codes and R.INDOOR_ESTIMATED in result.reason_codes
    assert "환기보다 제습이나 냉방" in result.message and A.VENTILATE in result.withheld
    assert "31" not in result.message  # 추정 온도 숫자는 싣지 않는다


def test_sticky_answer_today_lowers_ventilation(snapshot, rules):  # noqa: F811
    """오늘 '끈적해요'를 남긴 가구에는 '환기 좋음'(20℃ 이하) 단계에서만 환기를 권한다."""
    sticky = ComfortContext(sticky_today=True)
    outdoor(snapshot, 24.0, humidity=85.0)  # 꿉꿉 단계
    result = evaluate(snapshot, None, rules, NOW, estimate=est(31.0), comfort=sticky)
    assert result.action_code != A.VENTILATE and "제습이나 냉방" in result.message
    outdoor(snapshot, 24.0, humidity=60.0)  # 좋음 단계
    result = evaluate(snapshot, None, rules, NOW, estimate=est(31.0), comfort=sticky)
    assert result.action_code == A.VENTILATE


def test_dew_tier_does_not_touch_measured_homes(snapshot, indoor, rules):  # noqa: F811
    """집 안 습도를 잰 가구는 종전대로 안팎의 이슬점을 직접 비교한다(D-029).

    단계 문구가 붙지 않는다.
    """
    outdoor(snapshot, 24.0, humidity=85.0)
    reading = indoor.model_copy(update={"temperature_c": 28.0, "humidity_pct": 90.0})
    result = evaluate(snapshot, reading, rules, NOW, estimate=est(31.0))
    assert result.action_code == A.VENTILATE and R.OUTDOOR_MUGGY not in result.reason_codes


def test_rain_blocks_estimated_ventilation(snapshot, rules):  # noqa: F811
    outdoor(snapshot, 24.0)
    change(snapshot, K.PTY, value=1)
    result = evaluate(snapshot, None, rules, NOW, estimate=est(31.0))
    assert result.action_code != A.VENTILATE and R.INDOOR_ESTIMATED not in result.reason_codes


def test_estimate_blocks_heat_when_outdoor_is_hotter(snapshot, rules):  # noqa: F811
    """추정 31℃(높은 쪽 34.5℃), 바깥 36℃ → 열기 차단."""
    outdoor(snapshot, 36.0)
    result = evaluate(snapshot, None, rules, NOW, estimate=est(31.0))
    assert result.action_code == A.BLOCK_HEAT
    assert R.INDOOR_ESTIMATED in result.reason_codes
    assert A.VENTILATE in result.withheld


@pytest.mark.parametrize("value", [31.0, 36.0])
def test_estimate_never_triggers_cooling_or_the_guardrail(snapshot, rules, value):  # noqa: F811
    """추정이 28℃·30℃를 넘어도 냉방·위험 안내는 하지 않는다(직접 입력한 온도로만 한다)."""
    outdoor(snapshot, value)  # 바깥과 비슷해 환기도 열기 차단도 성립하지 않는다
    result = evaluate(snapshot, None, rules, NOW, estimate=est(value))
    assert result.action_code not in (A.USE_COOLING, A.HEAT_WARNING)
    assert R.HEAT_RISK_GUARDRAIL not in result.reason_codes
    assert R.COOLING_REQUIRED not in result.reason_codes


def test_measured_indoor_wins_over_the_estimate(snapshot, indoor, rules):  # noqa: F811
    """직접 입력한 온도가 있으면 추정은 쓰지 않는다."""
    indoor.temperature_c = 24.0  # 실측은 선선하다
    outdoor(snapshot, 20.0)
    result = evaluate(snapshot, indoor, rules, NOW, estimate=est(30.0))
    assert result.action_code != A.VENTILATE
    assert R.INDOOR_ESTIMATED not in result.reason_codes


def test_hot_answer_comes_before_estimated_block_heat(snapshot, rules):  # noqa: F811
    outdoor(snapshot, 32.0)
    comfort = ComfortContext(feeling="hot", has_cooling="yes", heating_type="unknown")
    result = evaluate(snapshot, None, rules, NOW, comfort=comfort, estimate=est(31.0))
    assert result.action_code == A.USE_COOLING and R.COMFORT_HOT in result.reason_codes


def test_disabled_config_ignores_the_estimate(snapshot, rules):  # noqa: F811
    outdoor(snapshot, 24.0)
    off = rules.model_copy(
        update={"indoor_estimate": rules.indoor_estimate.model_copy(update={"enabled": False})}
    )
    assert evaluate(snapshot, None, off, NOW, estimate=est(31.0)).action_code != A.VENTILATE


def test_level_uses_existing_thresholds(rules):  # noqa: F811
    assert [ie.level(est(v), rules) for v in (25.9, 26.0, 27.9, 28.0)] == [
        "low",
        "mid",
        "mid",
        "high",
    ]


def test_relative_level_within_the_day():
    day = (29.0, 35.0)
    assert [ie.relative_level(v, day) for v in (29.0, 30.9, 31.0, 32.9, 33.0, 35.0)] == [
        "low",
        "low",
        "mid",
        "mid",
        "high",
        "high",
    ]
    assert ie.relative_level(30.0, (30.0, 30.3)) == "mid"  # 하루 변화가 거의 없으면 보통
    assert ie.relative_level(30.0, None) is None


# ---------- 가구 정보 → 모델 조건 ----------


def building(floors=15, year=1998):
    return SimpleNamespace(get=lambda _id: SimpleNamespace(floors=floors, approval_year=year))


def home(**over):
    base = dict(housing_type="apartment", floor=8, window_direction="SE", building_id="B1")
    return SimpleNamespace(**{**base, **over})


def test_model_inputs():
    assert ie.model_inputs(home(), building()) == (("B", "middle", "S"), None)
    assert ie.model_inputs(home(floor=15, window_direction="NW"), building()) == (
        ("B", "top", "W"),
        None,
    )


@pytest.mark.parametrize(
    ("over", "reason"),
    [
        ({"housing_type": "row_multiplex"}, "UNSUPPORTED_BUILDING"),
        ({"floor": 1}, "UNSUPPORTED_BUILDING"),
        ({"floor": 0}, "UNSUPPORTED_BUILDING"),
        ({"floor": 16}, "UNSUPPORTED_BUILDING"),
        ({"floor": None}, "INPUT_MISSING"),
        ({"window_direction": None}, "INPUT_MISSING"),
        ({"building_id": None}, "INPUT_MISSING"),
    ],
)
def test_model_inputs_refuses(over, reason):
    assert ie.model_inputs(home(**over), building()) == (None, reason)


def test_building_without_year_is_input_missing():
    assert ie.model_inputs(home(), building(year=None)) == (None, "INPUT_MISSING")


# ---------- D-068 건물을 연결하지 않은 가구: 직접 넣은 준공연도·최상층 여부 ----------


def entered(**over):
    base = dict(building_id=None, built_year=2012, built_era=None, is_top_floor="no")
    return home(**{**base, **over})


def test_entered_year_and_top_floor_replace_the_building():
    assert ie.model_inputs(entered(), None) == (("D", "middle", "S"), None)
    assert ie.model_inputs(entered(is_top_floor="yes", built_year=1988), None) == (
        ("A", "top", "S"),
        None,
    )
    # 연도는 모르고 연식 구간만 고른 경우
    assert ie.model_inputs(entered(built_year=None, built_era="E"), None) == (
        ("E", "middle", "S"),
        None,
    )
    assert ie.year_source(entered(), None) == "entered"


@pytest.mark.parametrize(
    ("over", "reason"),
    [
        (
            {"built_year": None},
            "INPUT_MISSING",
        ),  # 연도도 구간도 없다. 기본 연식으로 대신하지 않는다
        ({"is_top_floor": None}, "INPUT_MISSING"),
        ({"is_top_floor": "unknown"}, "INPUT_MISSING"),  # 최상층인지 모르면 층 위치를 정할 수 없다
        ({"floor": 1}, "UNSUPPORTED_BUILDING"),
        ({"housing_type": "officetel"}, "UNSUPPORTED_BUILDING"),  # 아파트만 계산한다
    ],
)
def test_entered_inputs_refuse(over, reason):
    assert ie.model_inputs(entered(**over), None) == (None, reason)


def test_linked_building_wins_over_entered_values():
    """건물을 연결했으면 건물의 사용승인연도·층수가 먼저다(직접 넣은 값과 달라도)."""
    both = entered(building_id="B1", built_year=2020, is_top_floor="yes")
    assert ie.model_inputs(both, building(floors=15, year=1998)) == (("B", "middle", "S"), None)
    assert ie.year_source(both, building()) == "building"


def test_building_without_year_falls_back_to_the_entered_year():
    household = entered(building_id="B1")
    assert ie.model_inputs(household, building(year=None)) == (("D", "middle", "S"), None)
    assert ie.year_source(household, building(year=None)) == "entered"


# ---------- 외기 시간 기록 ----------


@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with sessionmaker(engine)() as session:
        yield session
    engine.dispose()


def fill(db, start, count, *, skip=(), sky=1):
    for k in range(count):
        if k in skip:
            continue
        db.add(
            OutdoorHourly(
                id=f"h{k}",
                mode="live",
                nx=60,
                ny=121,
                hour_utc=start + timedelta(hours=k),
                temp_c=25.0 + (k % 24) * 0.2,
                sky=sky,
                updated_at=start,
            )
        )
    db.commit()


def test_history_needs_73_hours(db):
    start = HOUR - timedelta(hours=72)
    fill(db, start, 73)
    history = ie.load_history(db, "live", 60, 121, HOUR + timedelta(minutes=30), max_gap_h=3)
    assert len(history) == 73
    assert (history[-1].month, history[-1].day, history[-1].hour) == (8, 5, 21)  # 한국 시간
    assert history[0].cloud_tenths == 1.0
    assert ie.load_history(db, "live", 61, 121, HOUR, max_gap_h=3) is None  # 다른 격자


def test_short_gaps_are_filled_long_gaps_are_not(db):
    start = HOUR - timedelta(hours=72)
    fill(db, start, 73, skip=(10, 11, 12))
    history = ie.load_history(db, "live", 60, 121, HOUR, max_gap_h=3)
    assert history is not None and history[11].temp_c == pytest.approx(27.2)  # 양옆 값 사이
    assert ie.load_history(db, "live", 60, 121, HOUR, max_gap_h=2) is None


def test_missing_latest_hour_is_not_extrapolated(db):
    fill(db, HOUR - timedelta(hours=72), 72)  # 지금 시각의 값이 없다
    assert ie.load_history(db, "live", 60, 121, HOUR, max_gap_h=3) is None


def test_record_outdoor_upserts_temp_and_forecast_sky(db, snapshot):  # noqa: F811
    from app.domain.env import ForecastHour, ForecastResult

    observed = snapshot.values[K.TEMP_C].observed_at
    snapshot.forecast = ForecastResult(
        hours=[ForecastHour(valid_at=observed + timedelta(hours=1), temp_c=30.0, sky=3.0)],
        source="kma.getUltraSrtFcst",
        issued_at=observed,
        fetched_at=observed,
        quality="valid",
        mode=Mode.LIVE,
    )
    ie.record_outdoor(db, snapshot, GRID, NOW)
    ie.record_outdoor(db, snapshot, GRID, NOW)  # 같은 시간을 다시 써도 행이 늘지 않는다
    db.commit()
    rows = db.scalars(select(OutdoorHourly).order_by(OutdoorHourly.hour_utc)).all()
    assert len(rows) == 2
    assert rows[0].temp_c == snapshot.values[K.TEMP_C].value and rows[0].sky is None
    assert rows[1].temp_c is None and rows[1].sky == 3  # 예보 기온은 관측으로 쌓지 않는다


def test_demo_values_are_not_recorded(db, snapshot):  # noqa: F811
    snapshot.mode = Mode.DEMO
    ie.record_outdoor(db, snapshot, GRID, NOW)
    db.commit()
    assert db.scalars(select(OutdoorHourly)).all() == []


def test_day_period_boundaries_come_from_config_and_match_the_screen(rules):  # noqa: F811
    """D-091: 오전·오후·저녁 경계 5·12·18시. 화면의 같은 숫자가 설정과 어긋나면 실패한다."""
    import re
    from pathlib import Path

    periods = rules.indoor_estimate.day_periods
    spans = periods.spans()
    assert spans == (("morning", 5, 12), ("afternoon", 12, 18), ("evening", 18, 24))
    web = Path(__file__).resolve().parents[2] / "apps/web/src/onjip"
    source = (web / "thermal.ts").read_text(encoding="utf-8")
    declared = re.search(r"PERIOD_HOURS: [^=]+= \{([^}]+)\}", source).group(1)
    assert {
        key: (int(lo), int(hi))
        for key, lo, hi in re.findall(r"(\w+): \[(\d+), (\d+)\]", declared)
    } == {key: (lo, hi) for key, lo, hi in spans}
    copy = (web / "copy.ts").read_text(encoding="utf-8")
    labels = ", ".join(f"{key}: '{lo}~{hi - 1}시'" for key, lo, hi in spans)
    assert f"periodHours: {{ {labels} }}" in copy


def test_day_periods_must_be_ordered():
    import pytest
    from app.rules.config import DayPeriods

    with pytest.raises(ValueError):
        DayPeriods(morning_from_hour=12, afternoon_from_hour=5, evening_from_hour=18)
