from fastapi import APIRouter

from app.domain.api import ActionIn, ActionOut, ErrorResponse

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
def record_action(recommendation_id: str, body: ActionIn):
    """Recommendation must belong to the session household (else 404). Same idempotency_key
    returns the stored row with duplicate=true and status 200."""
    raise NotImplementedError
