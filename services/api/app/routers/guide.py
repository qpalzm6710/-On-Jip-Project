"""제도 안내(D-037)와 우리 집 창 일조(D-038).

둘 다 포인트·쿠폰 없이 '앱을 계속 쓸 이유'가 되는 무료 정보 기능이다 (D-035).
"""

from fastapi import APIRouter, Depends, Query, Request

from app import benefits, sunlight
from app.db.models import Household
from app.domain.api import (
    BenefitOut,
    BenefitsOut,
    BuildingDongsOut,
    BuildingLookupIn,
    BuildingLookupOut,
    BuildingOut,
    ErrorResponse,
    SunDayOut,
    SunlightOut,
)
from app.domain.enums import WindowDirection
from app.routers.deps import current_household, fail

HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["guide"])
AUTH = {401: {"model": ErrorResponse}}

# 8방위 → 방위각(북 0°, 동 90°). 판단 기준값이 아니라 방위의 정의다.
AZIMUTH = {
    WindowDirection.N: 0,
    WindowDirection.NE: 45,
    WindowDirection.E: 90,
    WindowDirection.SE: 135,
    WindowDirection.S: 180,
    WindowDirection.SW: 225,
    WindowDirection.W: 270,
    WindowDirection.NW: 315,
}
LOOKUP_RADIUS_M = 60  # 위치 오차(실내 GPS 수십 m)를 덮는 검색 반경. 후보를 고르게 할 뿐이다.
LOOKUP_LIMIT = 6


def benefit_out(item) -> BenefitOut:
    return BenefitOut(
        code=item.code,
        title=item.title,
        summary=item.summary,
        details=item.details,
        contact=item.contact,
        links=[{"label": link.label, "url": str(link.url)} for link in item.links],
        show_until=item.show_until,
        safety_notice=item.safety_notice,
    )


@router.get("/benefits", response_model=BenefitsOut, responses=AUTH)
def get_benefits(request: Request, household: Household = HOUSEHOLD_DEP):
    state = request.app.state
    config = state.benefits_config
    answered = household.pays_electricity_separately
    return BenefitsOut(
        benefits_version=config.benefits_version,
        checked_at=config.checked_at,
        lead=config.lead,
        hidden_for_unanswered=answered in (None, "unknown")
        and any(i.show_when == "pays_electricity_separately" for i in config.items),
        items=[benefit_out(i) for i in benefits.visible_items(config, answered, state.now())],
    )


def building_out(b) -> BuildingOut:
    return BuildingOut(
        building_id=b.id,
        dong=b.dong,
        name=b.name,
        floors=b.floors,
        height_m=b.height_m,
        approval_year=b.approval_year,
    )


def _index_or_404(state, household):
    if state.building_index is None or household.mode not in state.sunlight_config.enabled_modes:
        fail(404, "건물 자료가 없는 지역이에요.")
    return state.building_index


@router.post(
    "/buildings/lookup",
    response_model=BuildingLookupOut,
    responses={**AUTH, 404: {"model": ErrorResponse}},
)
def lookup_buildings(
    body: BuildingLookupIn, request: Request, household: Household = HOUSEHOLD_DEP
):
    """지금 위치로 우리 건물 후보를 찾는다. 위치는 저장하지도 기록하지도 않는다(POST 본문)."""
    index = _index_or_404(request.app.state, household)
    found = index.candidates(body.lon, body.lat, LOOKUP_RADIUS_M, LOOKUP_LIMIT)
    return BuildingLookupOut(pilot_area="수원시 장안구", items=[building_out(b) for b in found])


@router.get("/buildings/dongs", response_model=BuildingDongsOut, responses={**AUTH, 404: {}})
def list_building_dongs(request: Request, household: Household = HOUSEHOLD_DEP):
    """D-060: 건물 자료가 있는 동 목록. 위치 없이 건물을 찾을 때 먼저 동을 고른다."""
    index = _index_or_404(request.app.state, household)
    return BuildingDongsOut(pilot_area="수원시 장안구", dongs=index.dongs())


@router.get(
    "/buildings/search",
    response_model=BuildingLookupOut,
    responses={**AUTH, 404: {"model": ErrorResponse}},
)
def search_buildings(
    request: Request,
    dong: str = Query(min_length=1, max_length=20),
    q: str = Query(min_length=2, max_length=40),
    household: Household = HOUSEHOLD_DEP,
):
    """D-060: 위치를 쓰지 않고 동과 건물 이름으로 우리 건물 후보를 찾는다."""
    index = _index_or_404(request.app.state, household)
    found = index.search(dong, q, LOOKUP_LIMIT)
    return BuildingLookupOut(pilot_area="수원시 장안구", items=[building_out(b) for b in found])


@router.get("/sunlight", response_model=SunlightOut, responses=AUTH)
def get_sunlight(request: Request, household: Household = HOUSEHOLD_DEP):
    state = request.app.state
    cfg = state.sunlight_config
    index = state.building_index
    if index is None or household.mode not in cfg.enabled_modes:
        return SunlightOut(status="not_available")
    building = index.get(household.building_id) if household.building_id else None
    missing = [
        name
        for name, value in (
            ("building", building),
            ("floor", household.floor),
            ("window_direction", household.window_direction),
        )
        if value is None
    ]
    base = {
        "sunlight_version": cfg.sunlight_version,
        "building": building_out(building) if building else None,
        "floor": household.floor,
        "window_direction": household.window_direction,
    }
    if missing:
        return SunlightOut(status="needs_input", missing=missing, **base)
    spec = sunlight.WindowSpec(
        building=building,
        floor=household.floor,
        azimuth_deg=AZIMUTH[WindowDirection(household.window_direction)],
    )
    today = state.now().astimezone(sunlight.KST).date()
    days = []
    results = []
    for key, label, day in sunlight.reference_dates(cfg, today):
        result = sunlight.compute_day(index, spec, cfg, day, key, label)
        results.append(result)
        days.append(
            SunDayOut(
                key=result.key,
                label=result.label,
                day=result.day,
                facing_min=result.facing_min,
                sunny_min=result.sunny_min,
                uncertain_min=result.uncertain_min,
                estimated=result.estimated,
                intervals=[{"start": i.start, "end": i.end} for i in result.intervals],
                open_ratio_pct=open_ratio(result),
            )
        )
    first = results[0] if results else None
    return SunlightOut(
        status="ready",
        days=days,
        window_azimuth_deg=first.azimuth_deg if first else None,
        window_azimuth_corrected=bool(first and first.wall_matched)
        and abs((first.azimuth_deg - spec.azimuth_deg + 180) % 360 - 180) >= 1,
        **base,
    )


def open_ratio(result) -> int | None:
    """D-047: 가림 없는 창 대비 비율. 판단하지 못한 시간은 분모에서 뺀다."""
    known = result.facing_min - result.uncertain_min
    return round(result.sunny_min / known * 100) if known > 0 else None
