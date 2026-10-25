from datetime import timedelta
from uuid import uuid4

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.db.models import Household
from app.db.models import Session as SessionRow
from app.domain.api import (
    ErrorResponse,
    HouseholdIn,
    HouseholdOut,
    HouseholdPatch,
    RegionSearchResponse,
)
from app.routers.deps import current_household, fail, get_db, signer, utc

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
    )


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
    responses={422: {"model": ErrorResponse}},
)
def create_household(body: HouseholdIn, request: Request, response: Response, db: Session = DB_DEP):
    validate_dong(body.dong_code, request)
    settings = request.app.state.settings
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
    session = SessionRow(
        id=uuid4().hex,
        household_id=household.id,
        mode=settings.app_mode,
        created_at=now,
        expires_at=now + timedelta(seconds=settings.session_ttl_s),
    )
    db.add(session)
    db.commit()
    response.set_cookie(
        "onjip_session",
        signer(request, "household").dumps(session.id),
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.session_ttl_s,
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
    if any(v is None for k, v in values.items() if k != "dong_code"):
        fail(422, "모름은 unknown으로 입력해 주세요.")
    household = db.get(Household, household.id)
    for key, value in values.items():
        setattr(household, key, value)
    household.updated_at = request.app.state.now()
    db.commit()
    return household_out(household, request)
