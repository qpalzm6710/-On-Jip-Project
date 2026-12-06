from datetime import timedelta
from types import SimpleNamespace
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from sqlalchemy import exists, func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import benefits, indoor_estimate, living, timeline
from app.context import builder
from app.db.models import (
    ActionEvent,
    ComfortFeedback,
    EnvironmentSnapshotRow,
    Household,
    IndoorObservation,
    LivingCardEvent,
    RecommendationRow,
)
from app.domain.api import (
    ComfortBandOut,
    ErrorResponse,
    ForecastOut,
    HomeResponse,
    IndoorOut,
    IndoorThermalOut,
    LivingCardOut,
    MetaOut,
    MyResponses,
    Notice,
    OutdoorOut,
    RecommendationOut,
    RegionContextOut,
    ThermalPeriodOut,
    TimelineItemOut,
)
from app.domain.enums import Mode, Quality, RecommendationStatus, Stickiness
from app.domain.env import IndoorReading
from app.domain.recommendation import ComfortContext
from app.notify import kst_day_start
from app.routers.deps import current_household, get_db, utc
from app.routers.guide import benefit_out
from app.routers.households import household_out
from app.rules import engine

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["home"])


def latest(db, model, household, timefield, recommendation_id=None):
    query = select(model).where(model.household_id == household.id, model.mode == household.mode)
    if recommendation_id is not None:
        query = query.where(model.recommendation_id == recommendation_id)
    return db.scalar(query.order_by(timefield.desc(), model.id.desc()).limit(1))


def effective_indoor(db, household, scenario, now):
    manual = latest(db, IndoorObservation, household, IndoorObservation.entered_at)
    selected = utc(household.demo_scenario_set_at) if household.demo_scenario_set_at else now
    if manual and (
        household.mode == Mode.LIVE
        or household.demo_scenario_set_at is None
        or utc(manual.entered_at) > selected
    ):
        return IndoorReading(
            observation_id=manual.id,
            temperature_c=manual.temperature_c,
            source=manual.source,
            observed_at=utc(manual.observed_at),
            entered_at=utc(manual.entered_at),
            mode=household.mode,
            humidity_pct=manual.humidity_pct,
            stickiness=manual.stickiness,
        )
    if scenario is not None and scenario.indoor_temp_c is not None:
        from app.providers.fixtures import demo_observed_at

        return IndoorReading(
            observation_id=None,
            temperature_c=scenario.indoor_temp_c,
            source="demo",
            observed_at=demo_observed_at(now),
            entered_at=demo_observed_at(now),
            mode=household.mode,
            humidity_pct=scenario.indoor_humidity_pct,
        )
    return None


def done_today(db, household, code, now) -> bool:
    """이 생활 카드에 오늘(한국 날짜) '했어요'를 눌렀는가 (D-035)."""
    return (
        db.scalar(
            select(LivingCardEvent.id).where(
                LivingCardEvent.household_id == household.id,
                LivingCardEvent.mode == household.mode,
                LivingCardEvent.code == code,
                LivingCardEvent.kst_date == living.kst_date(now),
            )
        )
        is not None
    )


def safety_benefit(state, recommendation, now):
    """D-037: 4단계 안전 안내가 나가는 동안에만 경기 기후보험 청구 안내를 붙인다."""
    if not set(recommendation.reason_codes) & living.SAFETY_REASONS:
        return None
    item = benefits.safety_item(state.benefits_config, now)
    return benefit_out(item) if item else None


def comfort_context(db, household, rules, now):
    """Latest 체감 within rules.comfort_recent_min, plus the household's devices (QA X1)."""
    since = now - timedelta(minutes=rules.comfort_recent_min)
    row = db.scalar(
        select(ComfortFeedback)
        .where(
            ComfortFeedback.household_id == household.id,
            ComfortFeedback.mode == household.mode,
            ComfortFeedback.created_at >= since,
        )
        .order_by(ComfortFeedback.created_at.desc(), ComfortFeedback.id.desc())
        .limit(1)
    )
    # D-065: 오늘(한국 날짜) '끈적해요'를 남겼는가.
    sticky_today = bool(
        db.scalar(
            select(func.count())
            .select_from(IndoorObservation)
            .where(
                IndoorObservation.household_id == household.id,
                IndoorObservation.mode == household.mode,
                IndoorObservation.stickiness == Stickiness.STICKY,
                IndoorObservation.entered_at >= kst_day_start(now),
            )
        )
    )
    return ComfortContext(
        feeling=row.feeling if row else None,
        has_cooling=household.has_cooling,
        heating_type=household.heating_type,
        sticky_today=sticky_today,
    )


def has_response(model_id):
    """SQL condition: the recommendation received an action or comfort answer."""
    return or_(
        exists().where(ActionEvent.recommendation_id == model_id),
        exists().where(ComfortFeedback.recommendation_id == model_id),
    )


def supersede_unanswered(db, previous, now):
    """QA X4: a still-valid recommendation replaced without any answer is marked superseded."""
    if previous is None or previous.status != RecommendationStatus.ACTIVE:
        return
    if utc(previous.valid_until) <= now:
        return
    if db.scalar(select(has_response(previous.id))):
        return
    previous.status = RecommendationStatus.SUPERSEDED


def comfort_band_out(snapshot, rules, chosen_c=None):
    """D-048: 환기 시작 온도의 근거를 화면에 보인다. 평균기온 자료가 없으면 None."""
    mean = snapshot.outdoor_mean_7d
    if mean is None:
        return None
    start, used = engine.ventilation_start_c(snapshot, rules, chosen_c)
    cfg = rules.adaptive_ventilation
    band = (None, None)
    if (
        cfg is not None
        and mean.quality == Quality.VALID
        and mean.value is not None
        and cfg.mean_min_c <= mean.value <= cfg.mean_max_c
    ):
        band = tuple(round(x, 1) for x in engine.comfort_band(mean.value, cfg))
    return ComfortBandOut(
        mean_c=round(mean.value, 1) if mean.value is not None else None,
        quality=mean.quality,
        source=mean.source,
        station=mean.station,
        first_day=mean.first_day,
        last_day=mean.last_day,
        lower_c=band[0],
        upper_c=band[1],
        ventilate_start_c=round(start, 1),
        adaptive_used=used,
    )


def measure_suggested(state, resolved, now) -> bool:
    """D-063: 추정으로는 집 안이 더울 수 있는데 직접 잰 온도가 없는가.

    추정값으로 냉방·위험을 판단하지 않는다(D-051). 대신 '한 번 재 달라'는 신호로만 쓴다.
    시연 예시(sample)이면서 판단에 쓰지 않는 장면에서는 켜지 않는다.
    """
    thermal = resolved.thermal
    if thermal is None or thermal.estimate is None or not thermal.for_advice:
        return False
    rules = state.rules
    indoor = resolved.indoor
    if indoor is not None and builder.indoor_quality(indoor, rules, now) == Quality.VALID:
        return False
    return thermal.estimate.value_c >= rules.cooling_required_indoor_c


def indoor_thermal_out(
    thermal, recommendation, rules, *, measure_suggested: bool = False, year_source=None
):
    """D-051: 추정 실내 열환경 수준. 추정 온도 숫자는 내보내지 않는다."""
    if thermal is None:
        return None
    estimate = thermal.estimate
    return IndoorThermalOut(
        measure_suggested=measure_suggested,
        year_source=year_source if estimate is not None and not thermal.sample else None,
        valid=estimate is not None,
        model_version=indoor_estimate.MODEL_VERSION,
        scenario=rules.indoor_estimate.scenario,
        current=indoor_estimate.level(estimate, rules) if estimate else None,
        reason=thermal.reason,
        inputs_used=indoor_estimate.INPUTS_USED if estimate else [],
        used_for_advice="INDOOR_ESTIMATED" in (recommendation.reason_codes or []),
        sample=thermal.sample,
        periods=[
            ThermalPeriodOut(
                key=key,
                # 절대 수준은 그 시간대의 최고로(안전한 쪽), 상대 수준은 평균으로 본다.
                # 최고로 상대 수준을 보면 오전의 끝(정오 직전)이 오후와 같아져 차이가 보이지 않는다.
                level=indoor_estimate.level_of(peak, rules) if peak is not None else None,
                relative=indoor_estimate.relative_level(mean, thermal.day_range)
                if mean is not None
                else None,
            )
            for key, peak, mean in thermal.periods
        ],
        current_relative=indoor_estimate.relative_level(estimate.value_c, thermal.day_range)
        if estimate
        else None,
        peak_period=max(
            ((key, mean) for key, _, mean in thermal.periods if mean is not None),
            key=lambda item: item[1],
            default=(None, None),
        )[0],
    )


def observation_signature(values):
    return sorted((key, item.get("observed_at"), item["quality"]) for key, item in values.items())


def forecast_out(forecast, now):
    """화면에 내보낼 예보. 이미 지난 시각은 빼고, 믿을 수 없는 예보는 값을 싣지 않는다."""
    if forecast is None:
        return None
    usable = forecast.quality == Quality.VALID
    return ForecastOut(
        source=forecast.source,
        issued_at=forecast.issued_at,
        fetched_at=forecast.fetched_at,
        quality=forecast.quality,
        mode=forecast.mode,
        hours=[h.model_dump() for h in forecast.hours if usable and h.valid_at > now],
        error_type=forecast.error.error_type if forecast.error else None,
    )


def recommendation_out(row):
    fields = {
        name: getattr(row, name)
        for name in RecommendationOut.model_fields
        if name not in {"recommendation_id", "control_allowed"}
    }
    fields["created_at"] = utc(row.created_at)
    fields["valid_until"] = utc(row.valid_until)
    return RecommendationOut(recommendation_id=row.id, **fields)


@router.get("/meta", response_model=MetaOut)
def get_meta(request: Request):
    state = request.app.state
    return MetaOut(
        mode=state.settings.app_mode,
        rule_version=state.rules.rule_version,
        region_context_status=state.region_provider.status(),
        demo_scenarios_enabled=state.settings.app_mode == Mode.DEMO,
        password_reset_available=getattr(state, "mailer", None) is not None,
        consent_version=state.consent_document.version,
        demo_now=state.demo_now if state.settings.app_mode == Mode.DEMO else None,
    )


async def resolve_recommendation(state, db, household, now, *, persist=True):
    """Build the snapshot and return the household's current recommendation, creating it if needed.

    Shared by GET /home and the notification tick (D-031) so both see the same recommendation.
    A still-valid recommendation with unchanged inputs is reused, never duplicated.

    persist=False evaluates without writing anything: when no stored recommendation can be
    reused, `recommendation` is the unsaved draft (it has no `id`) and `persisted` is False.
    The tick uses this so that a household that never opens the app does not accumulate
    recommendations it was never shown (they would count as unanswered in 기록·담당자 화면).
    """
    mode = state.settings.app_mode
    region = state.registry.get(household.dong_code)
    scenario = None
    scenario_id = None
    if mode == Mode.DEMO:
        from app.providers import fixtures

        scenario_id = fixtures.stored_scenario(household.demo_scenario)
        scenario = fixtures.get_scenario(scenario_id)
        weather = state.weather_provider or fixtures.DemoWeatherProvider(scenario_id)
        air = state.air_provider or fixtures.DemoAirProvider(scenario_id)
        forecast = state.forecast_provider or fixtures.DemoForecastProvider(scenario_id)
    else:
        weather, air = state.live_providers() if region else (None, None)
        forecast = state.live_forecast() if region else None
    asos = state.asos_provider if mode == Mode.LIVE else None
    snapshot = await builder.build_snapshot(
        region, mode, weather, air, state.rules, now, forecast, asos=asos
    )
    # Sanitize all provider text before persistence and before returning it to the browser.
    snapshot = type(snapshot).model_validate(state.redact_data(snapshot.model_dump(mode="json")))
    indoor = effective_indoor(db, household, scenario, now)
    indoor_json = indoor.model_dump(mode="json") if indoor else None
    indoor_out = (
        IndoorOut(
            **{k: v for k, v in indoor.model_dump().items() if k != "mode"},
            quality=builder.indoor_quality(indoor, state.rules, now),
        )
        if indoor
        else None
    )
    values = {k: v.model_dump(mode="json") for k, v in snapshot.values.items()}
    # 저장하는 스냅숏 값. D-048: 권고가 참조하는 스냅숏에 판단 근거(최근 7일 평균기온)를 함께 남긴다
    # (AGENTS.md 5). 화면의 바깥 값(OutdoorOut)에는 넣지 않는다.
    stored_values = dict(values)
    if snapshot.outdoor_mean_7d is not None:
        stored_values["outdoor_mean_7d_c"] = snapshot.outdoor_mean_7d.model_dump(mode="json")
    # D-051: 외기 시간 기록을 쌓고, 직접 입력한 집 안 온도가 없을 때 쓸 추정값을 계산한다.
    thermal = None
    try:
        indoor_estimate.record_outdoor(db, snapshot, region, now)
        db.commit()
    except SQLAlchemyError:  # 같은 시간을 두 요청이 동시에 쓴 경우 등. 기록은 다음 기회에 쌓인다.
        db.rollback()
    if mode == Mode.LIVE:
        thermal = indoor_estimate.estimate_now(db, state, household, region, now)
    elif scenario is None or not (scenario.flags.heat_alert or scenario.flags.cold_alert):
        # D-055: 시연은 2026년 8월 폭염 기간의 기상으로 계산한 예시다. 특보 플래그 장면은 뺀다.
        thermal = indoor_estimate.demo_estimate(state, household, scenario, now)
    # 시연에서는 '추정으로 환기 안내' 장면에서만 판단에 쓴다. 나머지 장면은 수준 표시뿐이다.
    estimate = thermal.estimate if thermal and thermal.for_advice else None
    if estimate is not None:
        # 권고가 참조하는 스냅숏에 판단 근거로 남긴다(AGENTS.md 5). 화면의 바깥 값에는 넣지 않는다.
        stored_values["indoor_estimate"] = {
            "value": estimate.value_c,
            "plus_minus": estimate.plus_minus_c,
            "unit": "℃",
            "source": f"onjip.indoor_model.{indoor_estimate.MODEL_VERSION}",
            "scenario": estimate.scenario,
            "observed_at": estimate.hour_utc.isoformat(),
            "quality": "valid",
            "mode": mode,
        }
    comfort_ctx = comfort_context(db, household, state.rules, now)
    comfort_json = comfort_ctx.model_dump(mode="json")
    previous = latest(db, RecommendationRow, household, RecommendationRow.created_at)

    def evaluate():
        flags = scenario.flags if mode == Mode.DEMO else None
        return engine.evaluate(
            snapshot,
            indoor,
            state.rules,
            now,
            flags,
            comfort=comfort_ctx,
            estimate=estimate,
            vent_start_chosen_c=household.vent_start_c,
        )

    draft = None
    reuse = False
    if previous and utc(previous.valid_until) > now:
        old_snapshot = db.get(EnvironmentSnapshotRow, previous.snapshot_id)
        reuse = (
            old_snapshot is not None
            and old_snapshot.dong_code == household.dong_code
            and previous.demo_scenario == scenario_id
            and previous.indoor_json == indoor_json
            and observation_signature(old_snapshot.values_json)
            == observation_signature(stored_values)
            and utc(household.updated_at) <= utc(previous.created_at)
            and previous.rule_version == state.rules.rule_version
        )
        # Crossing the indoor freshness boundary invalidates a recommendation too.
        if reuse and indoor:
            reuse = builder.indoor_quality(
                indoor, state.rules, utc(previous.created_at)
            ) == builder.indoor_quality(indoor, state.rules, now)
        # A new 체감 answer only replaces the recommendation when it changes the result.
        if reuse and previous.comfort_json != comfort_json:
            draft = evaluate()
            reuse = (
                draft.action_code,
                draft.outcome,
                draft.secondary_action,
                draft.reason_codes,
            ) == (
                previous.action_code,
                previous.outcome,
                previous.secondary_action,
                previous.reason_codes,
            )
    if reuse:
        recommendation = previous
    elif not persist:
        recommendation = draft or evaluate()
    else:
        supersede_unanswered(db, previous, now)
        snapshot_id = str(uuid4())
        snapshot = snapshot.model_copy(update={"id": snapshot_id})
        db.add(
            EnvironmentSnapshotRow(
                id=snapshot_id,
                household_id=household.id,
                mode=mode,
                dong_code=household.dong_code,
                created_at=now,
                data_status=snapshot.data_status,
                values_json=stored_values,
                grid_json=snapshot.grid.model_dump() if snapshot.grid else None,
                station_json=snapshot.station.model_dump() if snapshot.station else None,
                errors_json=[error.model_dump(mode="json") for error in snapshot.errors],
                demo_scenario=scenario_id,
            )
        )
        db.flush()
        draft = draft or evaluate()
        recommendation = RecommendationRow(
            id=str(uuid4()),
            household_id=household.id,
            snapshot_id=snapshot_id,
            indoor_observation_id=indoor.observation_id if indoor else None,
            indoor_json=indoor_json,
            comfort_json=comfort_json,
            status=RecommendationStatus.ACTIVE,
            demo_scenario=scenario_id,
            **draft.model_dump(),
        )
        # "Latest" orders by created_at; ties (same clock tick) would fall back to random ids.
        if previous is not None and utc(previous.created_at) >= recommendation.created_at:
            recommendation.created_at = utc(previous.created_at) + timedelta(microseconds=1)
        db.add(recommendation)
        db.commit()
    return SimpleNamespace(
        region=region,
        snapshot=snapshot,
        values=values,
        indoor_out=indoor_out,
        recommendation=recommendation,
        scenario_id=scenario_id,
        persisted=reuse or persist,
        indoor=indoor,
        comfort=comfort_ctx,
        scenario=scenario,
        thermal=thermal,
    )


def living_cards_for(state, resolved, now):
    """지금 낼 생활 카드 (D-033). GET /home 과 카드 응답 저장이 같은 판단을 쓴다."""
    indoor = resolved.indoor
    return living.evaluate_cards(
        snapshot=resolved.snapshot,
        indoor=indoor,
        indoor_fresh=bool(
            indoor and builder.indoor_quality(indoor, state.rules, now) == Quality.VALID
        ),
        comfort=resolved.comfort,
        recommendation=resolved.recommendation,
        rules=state.rules,
        config=state.living_config,
        now=now,
        local_hour=getattr(resolved.scenario, "living_hour_kst", None),
    )


@router.get("/home", response_model=HomeResponse, responses={401: {"model": ErrorResponse}})
async def get_home(request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP):
    state = request.app.state
    now = state.now()
    mode = state.settings.app_mode
    resolved = await resolve_recommendation(state, db, household, now)
    region, snapshot, values = resolved.region, resolved.snapshot, resolved.values
    indoor_out, recommendation = resolved.indoor_out, resolved.recommendation
    scenario_id = resolved.scenario_id
    action = latest(db, ActionEvent, household, ActionEvent.created_at, recommendation.id)
    comfort = latest(db, ComfortFeedback, household, ComfortFeedback.created_at, recommendation.id)
    notices = [
        Notice(
            code="HEAT_RULES_V1",
            message="하절기 폭염 대응 4단계 기준으로 안내해요. 시범 운영 중이에요.",
        )
    ]
    if mode == Mode.LIVE:
        notices.append(
            Notice(
                code="ALERTS_NOT_CONNECTED",
                message="기상청 폭염·한파 특보는 아직 연결되지 않았어요",
            )
        )
    else:
        notices.append(Notice(code="DEMO_DATA", message="시연 데이터입니다"))
    if region is None:
        notices.append(
            Notice(
                code="REGION_UNKNOWN", message="행정동을 선택하면 외기 자료를 확인할 수 있습니다."
            )
        )
    region_status = state.region_provider.status()
    context = await state.region_provider.get_context(region) if region else None
    context_fields = {}
    if context:
        context_fields = {
            k: getattr(context, k)
            for k in (
                "indicator",
                "value",
                "unit",
                "base_year",
                "direction",
                "source",
                "sample_count",
                "nodata_count",
                "summary_method",
                "value_min",
                "value_max",
            )
        }
    if region_status != "완료":
        notices.append(Notice(code="REGION_CONTEXT_PENDING", message="지역 열환경 자료 준비 중"))
    elif context is not None and context.direction == "unconfirmed":
        # D-025: 등급 방향(10이 가장 더운지)은 경기연구원 확인 전이다. 참고용임을 명시한다.
        notices.append(
            Notice(
                code="REGION_CONTEXT_UNCONFIRMED",
                message="더위 강도 등급 기준 확인 중이에요. 참고용으로만 봐 주세요.",
            )
        )
    if any(
        error.error_type in {"not_configured", "key_inactive", "access_denied"}
        for error in snapshot.errors
    ):
        notices.append(
            Notice(code="PROVIDER_KEY_PENDING", message="외기 자료 제공 서비스 연결 준비 중입니다.")
        )
    sentence = {
        "insufficient": "외기 자료가 부족합니다. 현재 체감을 확인해 주세요.",
        "partial": "일부 외기 자료를 확인할 수 없습니다. 안내 근거를 확인해 주세요.",
        "ok": recommendation.title,
    }[snapshot.data_status]
    return HomeResponse(
        mode=mode,
        household=household_out(household, request),
        status_sentence=sentence,
        data_status=snapshot.data_status,
        recommendation=recommendation_out(recommendation),
        outdoor=OutdoorOut(
            values=values,
            station=snapshot.station.model_dump() if snapshot.station else None,
            grid=snapshot.grid.model_dump() if snapshot.grid else None,
            errors=[e.model_dump() for e in snapshot.errors],
            forecast=forecast_out(snapshot.forecast, now),
        ),
        indoor=indoor_out,
        comfort_band=comfort_band_out(snapshot, state.rules, household.vent_start_c),
        indoor_thermal=indoor_thermal_out(
            resolved.thermal,
            recommendation,
            state.rules,
            measure_suggested=measure_suggested(state, resolved, now),
            year_source=indoor_estimate.year_source(household, state.building_index),
        ),
        region_context=RegionContextOut(
            status=region_status,
            display_text="지역 열환경 자료 준비 중" if not context else "우리 동네 더위 강도",
            **context_fields,
        ),
        notices=notices,
        rule_version=state.rules.rule_version,
        living_cards=[
            LivingCardOut(
                code=c.code,
                kind=c.kind,
                title=c.title,
                message=c.message,
                basis=list(c.basis),
                respondable=c.code in state.living_config.respondable_cards,
                done_today=done_today(db, household, c.code, now),
            )
            for c in living_cards_for(state, resolved, now)
        ],
        living_version=state.living_config.living_version,
        safety_benefit=safety_benefit(state, recommendation, now),
        timeline=[
            TimelineItemOut(
                at=item.at,
                action_code=item.action_code,
                basis=item.basis,
                temp_c=item.temp_c,
                muggy=item.muggy,
            )
            for item in timeline.build_timeline(
                recommendation=recommendation,
                snapshot=snapshot,
                indoor=resolved.indoor,
                comfort=resolved.comfort,
                rules=state.rules,
                safety_reason_codes=state.notify_config.safety_reason_codes,
                vent_start_c=household.vent_start_c,
                now=now,
            )
        ],
        my_responses=MyResponses(
            action=action.response if action else None,
            action_reason=action.reason if action else None,
            # The 체감 this recommendation was based on stays selected after re-evaluation.
            comfort=comfort.feeling
            if comfort
            else (recommendation.comfort_json or {}).get("feeling"),
        ),
        demo_scenario=scenario_id,
        generated_at=now,
    )
