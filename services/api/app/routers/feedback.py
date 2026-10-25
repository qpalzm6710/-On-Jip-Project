from fastapi import APIRouter

from app.domain.api import ComfortIn, ComfortOut, ErrorResponse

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
def record_comfort(body: ComfortIn):
    raise NotImplementedError
