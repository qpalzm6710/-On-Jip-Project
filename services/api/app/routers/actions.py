from uuid import uuid4

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app import points
from app.db.models import ActionEvent, Household
from app.domain.api import ActionIn, ActionOut, ErrorResponse
from app.routers.deps import current_household, get_db, utc
from app.routers.events import insert_once, owned_recommendation

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["actions"])


@router.post(
    "/recommendations/{recommendation_id}/actions",
    response_model=ActionOut,
    status_code=201,
    responses={
        200: {"model": ActionOut, "description": "duplicate idempotency_key"},
        401: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
)
def record_action(
    recommendation_id: str,
    body: ActionIn,
    request: Request,
    response: Response,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    recommendation = owned_recommendation(db, recommendation_id, household)
    now = request.app.state.now()
    row, duplicate = insert_once(
        db,
        ActionEvent(
            id=str(uuid4()),
            household_id=household.id,
            mode=household.mode,
            recommendation_id=recommendation_id,
            response=body.response,
            reason=body.reason if body.response == "difficult" else None,
            idempotency_key=body.idempotency_key,
            created_at=now,
        ),
    )
    response.status_code = 200 if duplicate else 201
    awarded = 0
    config = request.app.state.points_config
    # D-034: 유효한 권고에 처음 '했어요'를 눌렀을 때만 적립한다. 지난 권고로는 쌓이지 않는다.
    if not duplicate and row.response == "done" and utc(recommendation.valid_until) > now:
        granted, already = points.award(
            db,
            household,
            source_key=f"action:{recommendation.id}",
            kind="action",
            code=recommendation.action_code,
            points=config.for_action(recommendation),
            recommendation_id=recommendation.id,
            now=now,
            config=config,
        )
        awarded = 0 if already else granted
    return ActionOut(
        action_event_id=row.id,
        recommendation_id=row.recommendation_id,
        response=row.response,
        reason=row.reason,
        created_at=utc(row.created_at),
        duplicate=duplicate,
        points_awarded=awarded,
    )
