from uuid import uuid4

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.db.models import ComfortFeedback, Household
from app.domain.api import ComfortIn, ComfortOut, ErrorResponse
from app.routers.deps import current_household, get_db, utc
from app.routers.events import insert_once, owned_recommendation

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["feedback"])


@router.post(
    "/comfort-feedback",
    response_model=ComfortOut,
    status_code=201,
    responses={
        200: {"model": ComfortOut, "description": "duplicate idempotency_key"},
        401: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
)
def record_comfort(
    body: ComfortIn,
    request: Request,
    response: Response,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    if body.recommendation_id:
        owned_recommendation(db, body.recommendation_id, household)
    row, duplicate = insert_once(
        db,
        ComfortFeedback(
            id=str(uuid4()),
            household_id=household.id,
            mode=household.mode,
            recommendation_id=body.recommendation_id,
            feeling=body.feeling,
            idempotency_key=body.idempotency_key,
            created_at=request.app.state.now(),
        ),
    )
    response.status_code = 200 if duplicate else 201
    return ComfortOut(
        comfort_feedback_id=row.id,
        recommendation_id=row.recommendation_id,
        feeling=row.feeling,
        created_at=utc(row.created_at),
        duplicate=duplicate,
    )
