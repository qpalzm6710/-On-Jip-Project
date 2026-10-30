from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from itsdangerous import BadSignature
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.db.models import (
    ActionEvent,
    ComfortFeedback,
    Household,
    IndoorObservation,
    RecommendationRow,
)
from app.domain.api import ErrorResponse, HistoryItem, HistoryResponse
from app.domain.enums import RecommendationStatus
from app.routers.deps import current_household, fail, get_db, signer, utc
from app.routers.home import has_response

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["history"])


@router.get("/history", response_model=HistoryResponse, responses={401: {"model": ErrorResponse}})
def get_history(
    request: Request,
    limit: int = Query(default=50, ge=1, le=200),
    cursor: str | None = None,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    boundary = None
    if cursor:
        try:
            payload = signer(request, "history").loads(cursor)
            if payload["household"] != household.id or payload["mode"] != household.mode:
                raise ValueError
            boundary = (datetime.fromisoformat(payload["time"]), payload["id"], payload["type"])
        except (BadSignature, ValueError, KeyError, TypeError):
            fail(422, "기록 페이지 위치가 올바르지 않습니다.")
    now = request.app.state.now()
    items = []
    for model, kind, timefield, fields in (
        (
            RecommendationRow,
            "recommendation",
            RecommendationRow.created_at,
            ("action_code", "title"),
        ),
        (
            ActionEvent,
            "action",
            ActionEvent.created_at,
            ("recommendation_id", "response", "reason"),
        ),
        (ComfortFeedback, "comfort", ComfortFeedback.created_at, ("recommendation_id", "feeling")),
        (IndoorObservation, "indoor", IndoorObservation.entered_at, ("temperature_c",)),
    ):
        query = select(model).where(
            model.household_id == household.id, model.mode == household.mode
        )
        if model is RecommendationRow:
            # QA X4: only answered ones, or ones that expired unanswered; never superseded.
            query = query.where(
                RecommendationRow.status != RecommendationStatus.SUPERSEDED,
                or_(RecommendationRow.valid_until <= now, has_response(RecommendationRow.id)),
            )
        if boundary:
            time, row_id, row_kind = boundary
            query = query.where(
                or_(
                    timefield < time,
                    and_(timefield == time, model.id < row_id),
                    and_(timefield == time, model.id == row_id, kind < row_kind),
                )
            )
        rows = db.scalars(query.order_by(timefield.desc(), model.id.desc()).limit(limit + 1))
        for row in rows:
            items.append(
                HistoryItem(
                    type=kind,
                    id=row.id,
                    occurred_at=utc(getattr(row, timefield.key)),
                    **{field: getattr(row, field) for field in fields},
                )
            )
    items.sort(key=lambda item: (item.occurred_at, item.id, item.type), reverse=True)
    next_cursor = None
    if len(items) > limit:
        last = items[limit - 1]
        next_cursor = signer(request, "history").dumps(
            {
                "household": household.id,
                "mode": household.mode,
                "time": last.occurred_at.isoformat(),
                "id": last.id,
                "type": last.type,
            }
        )
    return HistoryResponse(mode=household.mode, items=items[:limit], next_cursor=next_cursor)
