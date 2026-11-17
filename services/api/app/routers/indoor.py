from uuid import uuid4

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.db.models import Household, IndoorObservation
from app.domain.api import ErrorResponse, IndoorCreated, IndoorIn
from app.domain.enums import IndoorMethod
from app.routers.deps import current_household, fail, get_db

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["indoor"])


@router.post(
    "/indoor-observations",
    response_model=IndoorCreated,
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def create_indoor_observation(
    body: IndoorIn, request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP
):
    now = request.app.state.now()
    if body.observed_at is not None and body.observed_at > now:
        fail(422, "관측 시각은 미래일 수 없습니다.")
    if body.method == IndoorMethod.DISPLAY and body.humidity_pct is not None:
        # D-042: 룸콘·에어컨 표시값에는 습도가 없다(D-036). 출처 모를 습도로 창문을 판단하지 않는다.
        fail(422, "룸콘·에어컨 표시값은 온도만 입력해 주세요.")
    row = IndoorObservation(
        id=str(uuid4()),
        household_id=household.id,
        mode=household.mode,
        temperature_c=body.temperature_c,
        humidity_pct=body.humidity_pct,
        stickiness=body.stickiness,
        location=body.location,
        observed_at=body.observed_at or now,
        entered_at=now,
        # D-036: 온습도계 값은 종전대로 "manual", 룸콘·에어컨 표시값은 "display"
        source="display" if body.method == IndoorMethod.DISPLAY else "manual",
    )
    db.add(row)
    db.commit()
    return IndoorCreated(
        observation_id=row.id,
        temperature_c=row.temperature_c,
        humidity_pct=row.humidity_pct,
        stickiness=row.stickiness,
        source=row.source,
        observed_at=row.observed_at,
        entered_at=row.entered_at,
    )
