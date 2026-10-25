from fastapi import APIRouter, Query

from app.domain.api import ErrorResponse, HistoryResponse

router = APIRouter(prefix="/api/v1", tags=["history"])


@router.get("/history", response_model=HistoryResponse, responses={401: {"model": ErrorResponse}})
def get_history(limit: int = Query(default=50, ge=1, le=200), cursor: str | None = None):
    """Only the session household's rows of the server mode. No household_id parameter."""
    raise NotImplementedError
