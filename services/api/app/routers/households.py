from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.db.models import Household
from app.domain.api import (
    ErrorResponse,
    HouseholdIn,
    HouseholdOut,
    HouseholdPatch,
    RegionSearchResponse,
)
from app.domain.enums import Mode
from app.routers.deps import (
    PENDING_CODE_COOKIE,
    account_cookie_persistent,
    account_from_cookie,
    current_household,
    fail,
    get_db,
    latest_consents,
    open_session,
    utc,
)
from app.routers.participation import pending_code

KST = ZoneInfo("Asia/Seoul")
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
        pays_electricity_separately=household.pays_electricity_separately,
        floor=household.floor,
        window_direction=household.window_direction,
        building_id=household.building_id,
        built_year=household.built_year,
        built_era=household.built_era,
        is_top_floor=household.is_top_floor,
        meter_reading_day=household.meter_reading_day,
        bill_discount_won=household.bill_discount_won,
        last_bill_won=household.last_bill_won,
        monthly_budget_won=household.monthly_budget_won,
        bill_so_far_won=household.bill_so_far_won,
        bill_so_far_on=household.bill_so_far_on,
    )


# D-030: 이 값들은 선택 입력이라 null이 '모름으로 되돌리기'다(다른 항목의 모름은 "unknown").
# D-037·D-038 가입 문항도 같은 규칙이다.
NULLABLE_FIELDS = (
    "dong_code",
    "monthly_usage_kwh",
    "cooling_power_w",
    "contract_type",
    "pays_electricity_separately",
    "floor",
    "window_direction",
    "building_id",
    "built_year",
    "built_era",
    "is_top_floor",
    "meter_reading_day",
    "bill_discount_won",
    "last_bill_won",
    "monthly_budget_won",
    "bill_so_far_won",
)


def validate_dong(code, request):
    if code is not None and request.app.state.registry.get(code) is None:
        fail(422, "목록에서 행정동을 선택해 주세요.")


def validate_building(building_id, request):
    """D-038: 시범 건물 자료에 있는 건물만 받는다(임의 문자열을 저장하지 않는다)."""
    if building_id is None:
        return
    index = request.app.state.building_index
    if index is None or index.get(building_id) is None:
        fail(422, "목록에서 건물을 선택해 주세요.")


@router.get("/regions", response_model=RegionSearchResponse)
def search_regions(request: Request, q: str = Query(min_length=1, max_length=40)):
    return {"items": [region_out(r) for r in request.app.state.registry.search(q)]}


@router.post(
    "/households",
    response_model=HouseholdOut,
    status_code=status.HTTP_201_CREATED,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
    },
)
def create_household(body: HouseholdIn, request: Request, response: Response, db: Session = DB_DEP):
    validate_dong(body.dong_code, request)
    validate_building(body.building_id, request)
    settings = request.app.state.settings
    # D-050: 로그인한 계정이 있으면 계정으로 등록한다. 참여 코드는 종전대로도 받는다.
    account = account_from_cookie(request, db)
    code = pending_code(request, db) if account is None else None
    if account is not None:
        if account.household_id is not None:
            fail(409, "이미 등록한 가구가 있어요.")
        privacy = latest_consents(db, account.id).get("privacy")
        current = request.app.state.consent_document.version
        # D-072: 동의서 version 이 바뀌면 옛 동의로는 새로 등록하지 않는다
        # (consent_v1.yaml 머리말의 약속).
        if privacy is None or not privacy.agreed or privacy.version != current:
            fail(403, "개인정보 수집·이용에 동의한 뒤에 등록할 수 있어요.")
    elif code is None and settings.app_mode == Mode.LIVE:
        fail(401, "로그인하거나 참여 코드를 먼저 입력해 주세요.")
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
    if account is not None:
        account.household_id = household.id  # 한 계정 = 한 가구
    open_session(
        db,
        request,
        response,
        household.id,
        code_id=code.id if code else None,
        account_id=account.id if account else None,
        # 로그인 유지를 끄고 들어온 계정이면 가구 세션도 세션 쿠키로 심는다(D-088).
        persistent=account is None or account_cookie_persistent(request),
    )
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
    if "building_id" in values:
        validate_building(values["building_id"], request)
    if any(v is None for k, v in values.items() if k not in NULLABLE_FIELDS):
        fail(422, "모름은 unknown으로 입력해 주세요.")
    household = db.get(Household, household.id)
    for key, value in values.items():
        setattr(household, key, value)
    now = request.app.state.now()
    if "bill_so_far_won" in values:
        # D-089: 입력한 날은 서버 시계의 한국 날짜다. 값을 지우면 날짜도 지운다.
        household.bill_so_far_on = (
            None if values["bill_so_far_won"] is None else now.astimezone(KST).date()
        )
    household.updated_at = now
    db.commit()
    return household_out(household, request)
