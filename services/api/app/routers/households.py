from fastapi import APIRouter, Query, status

from app.domain.api import (
    ErrorResponse,
    HouseholdIn,
    HouseholdOut,
    HouseholdPatch,
    RegionSearchResponse,
)

router = APIRouter(prefix="/api/v1", tags=["households"])


@router.get("/regions", response_model=RegionSearchResponse)
def search_regions(q: str = Query(min_length=1, max_length=40)):
    """Search Gyeonggi 읍면동 from gyeonggi_dong_grid.csv. Only these codes are accepted."""
    raise NotImplementedError


@router.post(
    "/households",
    response_model=HouseholdOut,
    status_code=status.HTTP_201_CREATED,
    responses={422: {"model": ErrorResponse}},
)
def create_household(body: HouseholdIn):
    """Create household in the server's mode and set the signed `onjip_session` cookie."""
    raise NotImplementedError


@router.get(
    "/households/current", response_model=HouseholdOut, responses={401: {"model": ErrorResponse}}
)
def get_current_household():
    raise NotImplementedError


@router.patch(
    "/households/current", response_model=HouseholdOut, responses={401: {"model": ErrorResponse}}
)
def patch_current_household(body: HouseholdPatch):
    raise NotImplementedError
