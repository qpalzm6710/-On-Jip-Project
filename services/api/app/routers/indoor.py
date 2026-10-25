from fastapi import APIRouter, status

from app.domain.api import ErrorResponse, IndoorCreated, IndoorIn

router = APIRouter(prefix="/api/v1", tags=["indoor"])


@router.post(
    "/indoor-observations",
    response_model=IndoorCreated,
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse}},
)
def create_indoor_observation(body: IndoorIn):
    """source=manual. entered_at=server now; observed_at defaults to now."""
    raise NotImplementedError
