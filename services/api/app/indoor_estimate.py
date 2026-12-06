"""추정 실내온도를 서비스에 연결하는 부분 (D-051, F-013).

1. 홈·알림 판단 때마다 그 격자의 외기(기온 관측, 하늘상태 예보)를 시간 단위로 쌓는다.
2. 가구 정보(주택 유형, 건물, 층, 창 방향)를 예측식의 조건으로 바꾼다.
3. 최근 72시간 이력이 있으면 지금의 추정 실내온도를 계산한다.

계산할 수 없으면 사유 코드만 돌려주고 값을 지어내지 않는다(AGENTS.md 3).
추정 온도는 서버 안에서만 쓰고 화면에는 수준(낮음·보통·높음)만 내보낸다.
"""

import json
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.db.models import OutdoorHourly
from app.domain.enums import EnvKey, HousingType, Mode, Quality
from app.indoor_model import LAGS_NEEDED, SKY_TO_TENTHS, HourInput, IndoorModelError, era_code

KST = ZoneInfo("Asia/Seoul")
MODEL_VERSION = "2026-11-18"
# 8방위로 받은 창 방향 → 예측식의 4방위.
# !! 가정: 남동·남서는 남향으로, 북동은 동향(오전 해), 북서는 서향(오후 해)으로 본다.
DIRECTION_TO_MODEL = {
    "S": "S", "SE": "S", "SW": "S", "E": "E", "NE": "E", "W": "W", "NW": "W", "N": "N",
}  # fmt: skip
INPUTS_USED = ["outdoor_temp", "sky", "approval_year", "floor", "window_direction"]
ERA_CODES = ("A", "B", "C", "D", "E")


@dataclass(frozen=True)
class IndoorEstimate:
    """지금의 추정 실내 공기온도. `plus_minus_c`는 예측식이 시뮬레이션을 따라가는 오차 범위다."""

    value_c: float
    plus_minus_c: float
    scenario: str
    hour_utc: datetime  # 어느 시간의 추정인가

    def low(self, extra: float) -> float:
        return self.value_c - self.plus_minus_c - extra

    def high(self, extra: float) -> float:
        return self.value_c + self.plus_minus_c + extra


@dataclass(frozen=True)
class EstimateResult:
    estimate: IndoorEstimate | None
    reason: str | None  # 계산하지 못한 사유
    sample: bool = False  # 시연용 예시인가 (D-055)
    # (시간대, 그 시간대 최고 추정 온도, 평균 추정 온도).
    # 절대 수준은 최고로, 상대 수준은 평균으로 본다.
    periods: tuple[tuple[str, float | None, float | None], ...] = ()
    for_advice: bool = True  # 이 추정을 판단(환기·열기 차단)에 써도 되는가
    day_range: tuple[float, float] | None = None  # 그날 추정 온도의 (최저, 최고). 상대 비교용


def _hour(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(minute=0, second=0, microsecond=0)


def record_outdoor(db, snapshot, region, now: datetime) -> None:
    """이 스냅숏의 기온 관측과 하늘상태 예보를 시간 기록에 반영한다. live 값만 쌓는다."""
    if snapshot.mode != Mode.LIVE or region is None:
        return
    updates: dict[datetime, dict] = {}
    temp = snapshot.values.get(EnvKey.TEMP_C)
    if (
        temp is not None
        and temp.quality == Quality.VALID
        and temp.value is not None
        and temp.observed_at is not None
        and temp.mode == Mode.LIVE
    ):
        updates.setdefault(_hour(temp.observed_at), {})["temp_c"] = float(temp.value)
    forecast = snapshot.forecast
    if forecast is not None and forecast.quality == Quality.VALID:
        for hour in forecast.hours:
            if hour.sky is not None:
                updates.setdefault(_hour(hour.valid_at), {})["sky"] = int(hour.sky)
    if not updates:
        return
    nx, ny = region.nx, region.ny  # 행정동의 기상청 격자
    existing = {
        _hour(row.hour_utc if row.hour_utc.tzinfo else row.hour_utc.replace(tzinfo=UTC)): row
        for row in db.scalars(
            select(OutdoorHourly).where(
                OutdoorHourly.mode == snapshot.mode,
                OutdoorHourly.nx == nx,
                OutdoorHourly.ny == ny,
                OutdoorHourly.hour_utc.in_(list(updates)),
            )
        )
    }
    for hour_utc, fields in updates.items():
        row = existing.get(hour_utc)
        if row is None:
            row = OutdoorHourly(
                id=str(uuid4()), mode=snapshot.mode, nx=nx, ny=ny, hour_utc=hour_utc, updated_at=now
            )
            db.add(row)
        for name, value in fields.items():
            setattr(row, name, value)
        row.updated_at = now


def _fill(values: list, max_gap: int, *, interpolate: bool) -> list | None:
    """빈 칸을 메운다. 양옆에 값이 있고 빈 구간이 max_gap 이하일 때만. 아니면 None(계산 불가)."""
    out = list(values)
    n = len(out)
    i = 0
    while i < n:
        if out[i] is not None:
            i += 1
            continue
        j = i
        while j < n and out[j] is None:
            j += 1
        if i == 0 or j == n or j - i > max_gap:
            return None
        left, right = out[i - 1], out[j]
        for k in range(i, j):
            if interpolate:
                out[k] = left + (right - left) * (k - i + 1) / (j - i + 1)
            else:  # 코드값은 섞을 수 없다. 가까운 쪽 값을 쓴다.
                out[k] = left if (k - i) < (j - k) else right
        i = j
    return out


def load_history(db, mode, nx: int, ny: int, now: datetime, max_gap_h: int):
    """지금 시각까지의 73시간(현재 + 이전 72시간) 이력. 모자라면 None."""
    end = _hour(now)
    start = end - timedelta(hours=LAGS_NEEDED)
    rows = {
        _hour(row.hour_utc if row.hour_utc.tzinfo else row.hour_utc.replace(tzinfo=UTC)): row
        for row in db.scalars(
            select(OutdoorHourly).where(
                OutdoorHourly.mode == mode,
                OutdoorHourly.nx == nx,
                OutdoorHourly.ny == ny,
                OutdoorHourly.hour_utc >= start,
                OutdoorHourly.hour_utc <= end,
            )
        )
    }
    hours = [start + timedelta(hours=k) for k in range(LAGS_NEEDED + 1)]
    temps = _fill(
        [rows[h].temp_c if h in rows else None for h in hours], max_gap_h, interpolate=True
    )
    skies = _fill([rows[h].sky if h in rows else None for h in hours], max_gap_h, interpolate=False)
    if temps is None or skies is None or any(s not in SKY_TO_TENTHS for s in skies):
        return None
    history = []
    for at, temp, sky in zip(hours, temps, skies, strict=True):
        local = at.astimezone(KST)
        history.append(
            HourInput(
                month=local.month,
                day=local.day,
                hour=local.hour,
                temp_c=temp,
                cloud_tenths=SKY_TO_TENTHS[sky],
            )
        )
    return history


def _from_building(household, building_index):
    """연결한 건물에서 읽은 (사용승인연도, 건물 층수). 쓸 수 없으면 None."""
    if not household.building_id:
        return None
    building = building_index.get(household.building_id) if building_index else None
    if building is None or building.approval_year is None or building.floors is None:
        return None
    return building.approval_year, building.floors


def _entered_era(household) -> str | None:
    """가구가 직접 넣은 준공연도(없으면 고른 연식 구간) → 준공연대 구간 (D-068)."""
    year = getattr(household, "built_year", None)
    if year is not None:
        return era_code(year)
    return getattr(household, "built_era", None)


def era_of(household, building_index) -> str | None:
    """가구의 준공연대 구간.

    추정과 같은 순서: 연결한 건물의 사용승인연도 → 직접 넣은 연도·구간 (D-068).
    """
    building = _from_building(household, building_index)
    if building is not None:
        return era_code(building[0])
    return _entered_era(household)


def year_source(household, building_index) -> str | None:
    """추정에 쓰는 준공연도의 출처: 연결한 건물("building") | 직접 입력("entered") | 없음."""
    if _from_building(household, building_index) is not None:
        return "building"
    return "entered" if _entered_era(household) is not None else None


def model_inputs(household, building_index):
    """가구 정보 → (준공연대, 층 위치, 창 방향). 못 바꾸면 (None, 사유).

    준공연대와 층 위치는 연결한 건물의 자료(사용승인연도, 건물 층수)가 먼저다.
    건물을 연결하지 않은 가구는 직접 넣은 준공연도(또는 연식 구간)와
    '최상층인가요' 답을 쓴다(D-068).
    건물 자료가 수원 장안구에만 있어서, 이 길이 없으면 다른 구의 아파트는 추정을 받을 수 없다.
    어느 쪽도 없으면 기본값으로 대신하지 않고 계산하지 않는다(AGENTS.md 3).
    """
    if household.housing_type != HousingType.APARTMENT:
        return None, "UNSUPPORTED_BUILDING"
    if household.floor is None or household.window_direction is None:
        return None, "INPUT_MISSING"
    direction = DIRECTION_TO_MODEL.get(str(household.window_direction))
    if direction is None:
        return None, "INPUT_MISSING"
    building = _from_building(household, building_index)
    if building is not None:
        approval_year, floors = building
        if household.floor <= 1 or household.floor > floors:
            return None, "UNSUPPORTED_BUILDING"  # 1층·반지하, 건물 층수와 맞지 않는 층
        position = "top" if household.floor == floors else "middle"
        return (era_code(approval_year), position, direction), None
    era = _entered_era(household)
    top = getattr(household, "is_top_floor", None)
    if era is None or top not in ("yes", "no"):
        return None, "INPUT_MISSING"
    if household.floor <= 1:
        return None, "UNSUPPORTED_BUILDING"  # 1층·반지하는 모델 범위 밖이다
    return (era, "top" if top == "yes" else "middle", direction), None


def estimate_now(db, state, household, region, now: datetime) -> EstimateResult | None:
    """지금의 추정. 기능이 꺼져 있으면 None, 계산하지 못하면 사유가 든 결과."""
    cfg = state.rules.indoor_estimate
    model = getattr(state, "indoor_model", None)
    if cfg is None or not cfg.enabled or model is None:
        return None
    if region is None or not any(region.sigungu.startswith(p) for p in cfg.sigungu_prefixes):
        return EstimateResult(None, "UNSUPPORTED_REGION")
    if now.astimezone(KST).month not in (6, 7, 8, 9):
        return EstimateResult(None, "OUT_OF_SEASON")
    inputs, reason = model_inputs(household, state.building_index)
    if inputs is None:
        return EstimateResult(None, reason)
    history = load_history(db, household.mode, region.nx, region.ny, now, cfg.max_gap_h)
    if history is None:
        return EstimateResult(None, "INSUFFICIENT_HISTORY")
    try:
        value, plus_minus = model.predict_now(*inputs, cfg.scenario, history)
    except IndoorModelError as error:
        return EstimateResult(None, error.reason)
    return EstimateResult(IndoorEstimate(value, plus_minus, cfg.scenario, _hour(now)), None)


def level_of(value_c: float, rules) -> str:
    """추정 온도 → 수준. 경계는 기존 규칙 값이다(환기 시작 26℃, 냉방 28℃)."""
    if value_c < rules.ventilate_indoor_min_c:
        return "low"
    if value_c < rules.cooling_required_indoor_c:
        return "mid"
    return "high"


def level(estimate: IndoorEstimate, rules) -> str:
    return level_of(estimate.value_c, rules)


# D-058: 그날 안에서의 상대 수준.
# 폭염일에는 절대 수준이 종일 '높음'이라 시간대 차이가 보이지 않는다.
# 그날 추정 온도의 최저~최고를 셋으로 나눠 어느 구간인지 본다.
# 판단 기준이 아니라 표시용이다.
RELATIVE_MIN_RANGE_C = 0.5  # 하루 변화가 이보다 작으면 모두 '보통'으로 본다


def relative_level(value_c: float, day_range: tuple[float, float] | None) -> str | None:
    if day_range is None:
        return None
    low, high = day_range
    if high - low < RELATIVE_MIN_RANGE_C:
        return "mid"
    position = (value_c - low) / (high - low)
    return "low" if position < 1 / 3 else "mid" if position < 2 / 3 else "high"


# ── 시연(demo) ────────────────────────────────────────────────────────────────
# 시연은 실제 날씨가 아니라 2026년 8월 폭염 기간의 수원 기상으로 계산한다(D-055).
# 모델이 여름만 계산하고 발표는 12월이기 때문이다. 결과에는 항상 sample=True 를 붙인다.
DEMO_DAY = (8, 8)  # 시연의 '오늘' (2026-08-08, 그 주에서 가장 더웠던 구간의 끝)
DEMO_HOME = ("C", "middle", "S")  # 가구 정보가 모자랄 때 쓰는 예시 집: 2001~2009 준공, 중간층, 남향


def load_demo_history(path) -> list[HourInput]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return [HourInput(*row) for row in data["hours"]]


def demo_estimate(state, household, scenario, now: datetime) -> EstimateResult | None:
    """시연용 추정.

    장면의 시(時)가 있으면 그 시각, 없으면 지금 시각(한국 시간)의 시연일로 계산한다.
    """
    cfg = state.rules.indoor_estimate
    model = getattr(state, "indoor_model", None)
    history = getattr(state, "demo_history", None)
    if cfg is None or not cfg.enabled or model is None or not history:
        return None
    hour = scenario.living_hour_kst if scenario and scenario.living_hour_kst is not None else None
    if hour is None:
        hour = now.astimezone(KST).hour
    inputs, _ = model_inputs(household, state.building_index)
    inputs = inputs or DEMO_HOME
    month, day = DEMO_DAY
    try:
        series = model.predict_series(*inputs, cfg.scenario, history)
    except IndoorModelError as error:
        return EstimateResult(None, error.reason, sample=True)
    today = {
        h.hour: value
        for h, value in zip(history, series.indoor_c, strict=True)
        if (h.month, h.day) == (month, day) and value is not None
    }
    if hour not in today:
        return EstimateResult(None, "INSUFFICIENT_HISTORY", sample=True)

    def spans(lo, hi):
        values = [today[h] for h in range(lo, hi) if h in today]
        return (max(values), sum(values) / len(values)) if values else (None, None)

    # 오전·오후·저녁의 경계는 config/rules_v0.yaml 의 indoor_estimate.day_periods (D-091)
    periods = tuple((key, *spans(lo, hi)) for key, lo, hi in cfg.day_periods.spans())
    at = datetime(2026, month, day, hour, tzinfo=KST).astimezone(UTC)
    estimate = IndoorEstimate(
        round(today[hour], 1), round(1.96 * series.rmse_c, 1), cfg.scenario, at
    )
    return EstimateResult(
        estimate,
        None,
        sample=True,
        periods=periods,
        for_advice=bool(scenario and scenario.use_estimate),
        day_range=(min(today.values()), max(today.values())),
    )
