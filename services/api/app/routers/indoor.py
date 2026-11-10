from uuid import uuid4

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.db.models import Household, IndoorObservation
from app.domain.api import ErrorResponse, IndoorCreated, IndoorIn
from app.routers.deps import current_household, get_db

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["indoor"])


@router.post(
    "/indoor-observations",
    response_model=IndoorCreated,
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse}},
)
def create_indoor_observation(
    body: IndoorIn, request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP
):
    now = request.app.state.now()
    if body.observed_at is not None and body.observed_at > now:
        from app.routers.deps import fail

        fail(422, "관측 시각은 미래일 수 없습니다.")
    row = IndoorObservation(
        id=str(uuid4()),
        household_id=household.id,
        mode=household.mode,
        temperature_c=body.temperature_c,
        humidity_pct=body.humidity_pct,
        location=body.location,
        observed_at=body.observed_at or now,
        entered_at=now,
        source="manual",
    )
    db.add(row)
    db.commit()
    return IndoorCreated(
        observation_id=row.id,
        temperature_c=row.temperature_c,
        humidity_pct=row.humidity_pct,
        source=row.source,
        observed_at=row.observed_at,
        entered_at=row.entered_at,
    )
