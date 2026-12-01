"""Demo-only router. main.py mounts it only when APP_MODE=demo."""

from collections.abc import AsyncIterator
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.db.models import Household
from app.domain.api import (
    DemoCompareHouseOut,
    DemoCompareOut,
    DemoScenarioInfo,
    DemoScenarioList,
    DemoScenarioSelect,
    ErrorResponse,
)
from app.domain.enums import (
    AIR_KEYS,
    WEATHER_KEYS,
    ActionCode,
    DataStatus,
    DemoScenario,
    EnvKey,
    Mode,
)
from app.domain.env import EnvironmentSnapshot
from app.providers.fixtures import demo_env_values as demo_values
from app.providers.fixtures import list_scenarios as scenario_definitions
from app.providers.fixtures import stored_scenario
from app.routers.deps import current_household, get_db, get_settings_dep
from app.settings import Settings

# Preserve the fixed public handler signatures. An async yield dependency scopes this
# context to one request; sync handlers inherit that context in FastAPI's worker thread.
_context: ContextVar[tuple[Household, Session]] = ContextVar("demo_request_context")


def _require_demo(settings: Annotated[Settings, Depends(get_settings_dep)]) -> None:
    if settings.app_mode != Mode.DEMO:
        raise HTTPException(status_code=404, detail="Not Found")


async def _request_context(
    household: Annotated[Household, Depends(current_household)],
    db: Annotated[Session, Depends(get_db)],
) -> AsyncIterator[None]:
    if household.mode != Mode.DEMO:
        raise HTTPException(status_code=404, detail="Not Found")
    token = _context.set((household, db))
    try:
        yield
    finally:
        _context.reset(token)


router = APIRouter(
    prefix="/api/v1/demo",
    tags=["demo"],
    dependencies=[Depends(_require_demo), Depends(_request_context)],
)


@router.get(
    "/scenarios", response_model=DemoScenarioList, responses={401: {"model": ErrorResponse}}
)
def list_scenarios():
    household, _ = _context.get()
    return DemoScenarioList(
        # QA X5: the home default (환기 가능) is the current scenario until one is chosen.
        current=stored_scenario(household.demo_scenario),
        items=[
            DemoScenarioInfo(id=s.id, label=s.label, description=s.description)
            for s in scenario_definitions()
        ],
    )


@router.put("/scenario", response_model=DemoScenarioList, responses={401: {"model": ErrorResponse}})
def select_scenario(body: DemoScenarioSelect):
    """Sets households.demo_scenario (+ demo_scenario_set_at) for the session household."""
    household, db = _context.get()
    household.demo_scenario = body.scenario.value
    household.demo_scenario_set_at = datetime.now(UTC)
    household.updated_at = household.demo_scenario_set_at
    db.add(household)
    db.commit()
    return list_scenarios()


compare_router = APIRouter(
    prefix="/api/v1/demo",
    tags=["demo"],
    dependencies=[Depends(_require_demo)],
)

# 비교 시연에서 고를 수 있는 시각(한국 시간). 2026-08-08 수원 기록에서 고른
# '보기 좋은 시각'일 뿐 판단 기준이 아니다.
#   14시: 한낮(바깥도 뜨거워 추정만으로는 판단하지 않는다), 17시: 해 질 무렵, 21시: 밤.
COMPARE_HOURS = (14, 17, 21)
DEFAULT_COMPARE_HOUR = 17
# 시연 기록(demo_history_2026.json)에는 기온·구름양만 있다.
# 엔진이 요구하는 나머지 값(습도·비·바람·대기질)은
# 기존 '추정으로 환기 안내' 시연 장면의 합성 값을 그대로 쓴다(새 가정값을 만들지 않는다).
COMPARE_ASSUMPTION_SCENE = DemoScenario.ESTIMATE_NIGHT
_COMPARE_PROFILES = (
    ("A", "A집", "노후(1990년 이하 준공) · 최상층 · 남향", "A", "top", "S"),
    ("B", "B집", "신축(2018년 이후 준공) · 중간층 · 북향", "E", "middle", "N"),
)
# 화면에 붙이는 짧은 이름표(표시용 글자이고 판단 기준이 아니다).
_ACTION_LABEL = {
    ActionCode.VENTILATE: "창문 환기",
    ActionCode.BLOCK_HEAT: "열기 차단",
    ActionCode.CHECK_COMFORT: "체감 확인",
    ActionCode.KEEP_SETTING: "지금 상태 유지",
    ActionCode.USE_COOLING: "냉방",
    ActionCode.CLOSE_WINDOW: "창문 닫기",
}


def temperature_basis(estimate, outdoor_c: float, rules, vent_start_c: float) -> str:
    """판단 근거의 온도 비교 한 줄(D-076). 엔진과 같은 식·설정값으로 계산해 보여 주기만 한다.

    습도·비·먼지 조건은 엔진이 따로 보므로 여기서는 말하지 않는다.
    """
    extra = rules.indoor_estimate.extra_margin_c
    low, high = estimate.low(extra), estimate.high(extra)
    vent_margin = rules.ventilate_temp_margin_c
    heat_margin = rules.heat_ingress_margin_c
    head = (
        f"추정 {estimate.value_c:g}℃에서 오차 {estimate.plus_minus_c:g}℃와 여유 {extra:g}℃를 "
        f"두면 {low:.1f}~{high:.1f}℃예요. "
    )
    if low >= vent_start_c and outdoor_c <= low - vent_margin:
        return head + (
            f"낮게 잡아도 바깥({outdoor_c:g}℃)보다 {vent_margin:g}℃ 넘게 더워 "
            "창문 환기가 도움이 돼요."
        )
    if low >= rules.ventilate_indoor_min_c and outdoor_c >= high + heat_margin:
        return head + f"높게 잡아도 바깥({outdoor_c:g}℃)이 더 뜨거워 열기를 막아요."
    if outdoor_c <= low:
        return head + (
            f"낮게 잡은 {low:.1f}℃가 바깥({outdoor_c:g}℃)보다 {vent_margin:g}℃ 넘게 덥지는 않아, "
            "틀리더라도 권하지 않는 쪽으로 환기를 권하지 않고 체감을 물어요."
        )
    return head + (
        f"바깥({outdoor_c:g}℃)이 이 범위 안에 있어, 창문을 열지 닫을지 추정만으로 "
        "정하지 않고 체감을 물어요."
    )


def build_demo_compare(model, history, rules, hour: int = DEFAULT_COMPARE_HOUR) -> DemoCompareOut:
    """같은 날씨에서 A집·B집에 시온이 실제로 내는 안내를 비교한다(D-076).

    추정 실내온도는 서비스와 같은 예측식·시나리오(rules.indoor_estimate.scenario)로 계산하고,
    판단은 홈 화면과 같은 규칙 엔진(engine.evaluate)이 낸다. 이 함수는 판단을 직접 정하지 않는다.
    """
    from app import indoor_estimate as ie
    from app.rules import engine

    if hour not in COMPARE_HOURS:
        raise HTTPException(status_code=422, detail="지원하지 않는 비교 시각입니다.")
    month, day = ie.DEMO_DAY
    cfg = rules.indoor_estimate
    if cfg is None or not cfg.enabled:
        raise HTTPException(status_code=503, detail="시연용 실내 추정이 꺼져 있습니다.")
    row = next((h for h in history if (h.month, h.day, h.hour) == (month, day, hour)), None)
    if row is None:
        raise HTTPException(status_code=422, detail="지원하지 않는 비교 시각입니다.")
    at = datetime(2026, month, day, hour, tzinfo=ie.KST).astimezone(UTC)

    values = demo_values(COMPARE_ASSUMPTION_SCENE, (*WEATHER_KEYS, *AIR_KEYS), at)
    values[EnvKey.TEMP_C] = values[EnvKey.TEMP_C].model_copy(update={"value": row.temp_c})
    snapshot = EnvironmentSnapshot(
        mode=Mode.DEMO,
        dong_code="demo-compare",
        created_at=at,
        values=values,
        data_status=DataStatus.OK,
    )

    estimates = {}
    for key, _, _, era, floor_pos, wdir in _COMPARE_PROFILES:
        series = model.predict_series(era, floor_pos, wdir, cfg.scenario, history)
        value = next(
            (
                v
                for h, v in zip(history, series.indoor_c, strict=True)
                if (h.month, h.day, h.hour) == (month, day, hour)
            ),
            None,
        )
        if value is None:
            raise HTTPException(status_code=503, detail="시연 비교 추정을 계산할 수 없습니다.")
        estimates[key] = ie.IndoorEstimate(
            round(value, 1), round(1.96 * series.rmse_c, 1), cfg.scenario, at
        )

    houses: list[DemoCompareHouseOut] = []
    for key, name, profile_label, era, floor_pos, wdir in _COMPARE_PROFILES:
        estimate = estimates[key]
        draft = engine.evaluate(snapshot, None, rules, at, estimate=estimate)
        vent_start_c, _ = engine.ventilation_start_c(snapshot, rules)
        houses.append(
            DemoCompareHouseOut(
                key=key,
                name=name,
                profile_label=profile_label,
                era=era,
                floor_position=floor_pos,
                window_direction=wdir,
                thermal_level=ie.level_of(estimate.value_c, rules),
                action_code=draft.action_code,
                action_label=_ACTION_LABEL.get(draft.action_code, draft.action_code.value),
                headline=draft.title,
                reason_summary=draft.message,
                temperature_basis=temperature_basis(estimate, row.temp_c, rules, vent_start_c),
                # home.measure_suggested 와 같은 조건(D-063):
                # 추정이 냉방 기준 이상인데 직접 잰 온도가 없다.
                measure_suggested=estimate.value_c >= rules.cooling_required_indoor_c,
                relative_cooler_than_a_c=(
                    round(estimates["A"].value_c - estimate.value_c, 1) if key != "A" else None
                ),
            )
        )

    return DemoCompareOut(
        mode=Mode.DEMO,
        sample=True,
        region_label="경기도 수원시",
        date_label="2026년 8월 8일 기상 기록 (시연 예시)",
        hour_kst=hour,
        weather_app_temp_c=round(row.temp_c, 1),
        cloud_tenths=row.cloud_tenths,
        available_hours=list(COMPARE_HOURS),
        rule_version=rules.rule_version,
        zero_hardware_note=(
            "실내 센서나 스마트 가전 없이, 최근 72시간의 바깥 기온·구름양과 "
            "집 정보(준공연대·층 위치·창문 방향)를 EnergyPlus 건물 시뮬레이션으로 만든 "
            "예측식에 넣어 집 안 더위를 추정합니다."
        ),
        safety_principle_note=(
            "추정값은 창문 환기와 열기 차단에만 씁니다. 추정에는 오차와 여유를 빼서, "
            "틀리더라도 '권하지 않는 쪽'으로 판단합니다. "
            "냉방과 위험 판단은 직접 잰 집 안 온도와 체감 응답으로만 합니다."
        ),
        assumption_note=(
            "기온과 구름양은 2026년 8월 8일 수원 기록입니다. "
            "습도·비·바람·대기질은 기록에 없어 시연용 가정값"
            f"(습도 {values[EnvKey.HUMIDITY_PCT].value:g}%, 비 없음, 미세먼지 좋음)을 씁니다. "
            "판단은 실제 서비스와 같은 기준과 엔진으로 냈습니다."
        ),
        houses=houses,
    )


@compare_router.get(
    "/compare",
    response_model=DemoCompareOut,
    responses={404: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def demo_compare(request: Request, hour: int = Query(default=DEFAULT_COMPARE_HOUR, ge=0, le=23)):
    """같은 날씨에서 A집(노후·최상층·남향)과 B집(신축·중간층·북향)에 시온이 내는 안내 비교.

    시연 전용(APP_MODE=demo).
    """
    state = request.app.state
    model = getattr(state, "indoor_model", None)
    history = getattr(state, "demo_history", None)
    if model is None or not history:
        raise HTTPException(status_code=503, detail="시연용 실내 추정 모델이 준비되지 않았습니다.")
    return build_demo_compare(model, history, state.rules, hour=hour)
