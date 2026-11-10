from uuid import uuid4

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.db.models import Household
from app.domain.api import (
    ErrorResponse,
    HouseholdIn,
    HouseholdLocationIn,
    HouseholdOut,
    HouseholdPatch,
    RegionSearchResponse,
)
from app.domain.enums import Mode
from app.providers.ggclimate import haversine_km
from app.routers.deps import PENDING_CODE_COOKIE, current_household, fail, get_db, open_session, utc
from app.routers.participation import pending_code

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["households"])


def region_out(region):
    if region is None:
        return None
    return {**region.model_dump(), "label": region.label}


def household_out(household, request):
    return HouseholdOut(
        id=household.id,
        mode=household.mode,
        dong_code=household.dong_code,
        region=region_out(request.app.state.registry.get(household.dong_code)),
        has_cooling=household.has_cooling,
        heating_type=household.heating_type,
        housing_type=household.housing_type,
        created_at=utc(household.created_at),
        updated_at=utc(household.updated_at),
        monthly_usage_kwh=household.monthly_usage_kwh,
        cooling_power_w=household.cooling_power_w,
        contract_type=household.contract_type,
        location_set=household.loc_lat is not None and household.loc_lon is not None,
        location_available=request.app.state.settings.household_location_enabled,
    )


# D-030: 이 값들은 선택 입력이라 null이 '모름으로 되돌리기'다(다른 항목의 모름은 "unknown").
NULLABLE_FIELDS = ("dong_code", "monthly_usage_kwh", "cooling_power_w", "contract_type")


def validate_dong(code, request):
    if code is not None and request.app.state.registry.get(code) is None:
        fail(422, "목록에서 행정동을 선택해 주세요.")


@router.get("/regions", response_model=RegionSearchResponse)
def search_regions(request: Request, q: str = Query(min_length=1, max_length=40)):
    return {"items": [region_out(r) for r in request.app.state.registry.search(q)]}


@router.post(
    "/households",
    response_model=HouseholdOut,
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def create_household(body: HouseholdIn, request: Request, response: Response, db: Session = DB_DEP):
    validate_dong(body.dong_code, request)
    settings = request.app.state.settings
    code = pending_code(request, db)
    if code is None and settings.app_mode == Mode.LIVE:
        fail(401, "참여 코드를 먼저 입력해 주세요.")
    now = request.app.state.now()
    household = Household(
        id=str(uuid4()),
        mode=settings.app_mode,
        created_at=now,
        updated_at=now,
        **body.model_dump(mode="json"),
    )
    db.add(household)
    db.flush()
    if code is not None:
        code.household_id = household.id  # one code = one household from now on
        response.delete_cookie(PENDING_CODE_COOKIE)
    open_session(db, request, response, household.id, code_id=code.id if code else None)
    return household_out(household, request)


@router.get(
    "/households/current", response_model=HouseholdOut, responses={401: {"model": ErrorResponse}}
)
def get_current_household(request: Request, household: Household = HOUSEHOLD_DEP):
    return household_out(household, request)


@router.patch(
    "/households/current", response_model=HouseholdOut, responses={401: {"model": ErrorResponse}}
)
def patch_current_household(
    body: HouseholdPatch,
    request: Request,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    values = body.model_dump(mode="json", exclude_unset=True)
    if "dong_code" in values:
        validate_dong(values["dong_code"], request)
    if any(v is None for k, v in values.items() if k not in NULLABLE_FIELDS):
        fail(422, "모름은 unknown으로 입력해 주세요.")
    household = db.get(Household, household.id)
    # D-035: 동네를 바꾸면 예전 동네 기준으로 확인한 위치는 더 이상 맞지 않는다. 지운다.
    if "dong_code" in values and values["dong_code"] != household.dong_code:
        household.loc_lat = household.loc_lon = None
    for key, value in values.items():
        setattr(household, key, value)
    household.updated_at = request.app.state.now()
    db.commit()
    return household_out(household, request)


LOCATION_ERRORS = {
    401: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
}


@router.put("/households/current/location", response_model=HouseholdOut, responses=LOCATION_ERRORS)
def set_location(
    body: HouseholdLocationIn,
    request: Request,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    """가구 위치를 약 100m 단위로 뭉개 저장한다 (D-035). 정확한 좌표는 저장하지 않는다.

    고른 동네와 동떨어진 위치는 받지 않는다. 위치로 동네를 대신 정하지도 않는다(AGENTS.md 8).
    """
    settings = request.app.state.settings
    if not settings.household_location_enabled:
        fail(404, "경로를 찾을 수 없습니다.")  # 꺼 둔 배포에서는 위치를 받지 않는다
    region = request.app.state.registry.get(household.dong_code)
    if region is None:
        fail(422, "동네를 먼저 골라 주세요.")
    if region.lon is None or region.lat is None:
        fail(422, "이 동네는 아직 위치 설정을 지원하지 않아요.")
    if (
        haversine_km(region.lon, region.lat, body.lon, body.lat)
        > settings.household_location_max_km
    ):
        fail(422, "고른 동네와 위치가 맞지 않아요. 집에서 다시 시도해 주세요.")
    digits = settings.household_location_decimals
    household = db.get(Household, household.id)
    household.loc_lat, household.loc_lon = round(body.lat, digits), round(body.lon, digits)
    # 위치는 4단계 판단의 입력이 아니므로 updated_at 을 바꾸지 않는다(권고를 새로 만들지 않게).
    db.commit()
    return household_out(household, request)


@router.delete(
    "/households/current/location",
    response_model=HouseholdOut,
    responses={401: {"model": ErrorResponse}},
)
def clear_location(request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP):
    """위치 지우기. 기능을 꺼 둔 배포에서도 지울 수는 있다(이미 저장된 위치가 남지 않게)."""
    household = db.get(Household, household.id)
    household.loc_lat = household.loc_lon = None
    db.commit()
    return household_out(household, request)
