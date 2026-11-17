from uuid import uuid4

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.db.models import ActionEvent, Household
from app.domain.api import ActionIn, ActionOut, ErrorResponse
from app.domain.enums import Outcome, RecommendationStatus
from app.routers.deps import current_household, fail, get_db, utc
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
        409: {"model": ErrorResponse},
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
    # 404 unless it is this household's
    rec = owned_recommendation(db, recommendation_id, household)
    # D-042: 실행 응답은 아직 바뀌지 않은 권고(advice)에만 받는다(D-012).
    # 응답이 있는 권고는 superseded가 되지 않으므로 같은 키의 재전송은 아래에서 그대로 처리된다.
    if rec.outcome != Outcome.ADVICE or rec.status == RecommendationStatus.SUPERSEDED:
        fail(409, "안내가 바뀌었어요. 화면을 새로 고친 뒤 다시 눌러 주세요.")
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
    return ActionOut(
        action_event_id=row.id,
        recommendation_id=row.recommendation_id,
        response=row.response,
        reason=row.reason,
        created_at=utc(row.created_at),
        duplicate=duplicate,
    )
