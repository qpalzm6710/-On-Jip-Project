"""뽀송 캐시 조회와 생활 카드 응답 (DECISIONS D-034)."""

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import points
from app.db.models import Household, PointLedger
from app.domain.api import ErrorResponse, LivingCardDoneOut, PointEntry, PointsOut
from app.domain.enums import LivingCardCode
from app.routers.deps import current_household, fail, get_db, utc
from app.routers.home import living_cards_for, resolve_recommendation

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)
RECENT_LIMIT = 20

router = APIRouter(prefix="/api/v1", tags=["points"])
AUTH = {401: {"model": ErrorResponse}}


def living_source_key(code, now) -> str:
    """생활 카드는 카드별로 하루(한국 날짜)에 한 번 적립한다."""
    return f"living:{code}:{points.kst_date(now)}"


@router.get("/points", response_model=PointsOut, responses=AUTH)
def get_points(request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP):
    state = request.app.state
    config = state.points_config
    rows = db.scalars(
        select(PointLedger)
        .where(PointLedger.household_id == household.id, PointLedger.mode == household.mode)
        .order_by(PointLedger.created_at.desc(), PointLedger.id.desc())
        .limit(RECENT_LIMIT)
    ).all()
    return PointsOut(
        enabled=config.enabled(household.mode),
        points_version=config.points_version,
        balance=points.balance(db, household),
        today_earned=points.today_earned(db, household, state.now()),
        daily_cap=config.daily_cap,
        redeemable=False,  # 제휴처·교환 비율이 정해지지 않았다
        recent=[
            PointEntry(created_at=utc(r.created_at), kind=r.kind, code=r.code, points=r.points)
            for r in rows
        ],
    )


@router.post(
    "/living-cards/{code}/done",
    response_model=LivingCardDoneOut,
    responses={**AUTH, 409: {"model": ErrorResponse}},
)
async def living_card_done(
    code: LivingCardCode,
    request: Request,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    """지금 보이는 생활 카드에 '했어요'. 같은 카드는 하루에 한 번만 적립된다(중복 요청에 안전)."""
    state = request.app.state
    now = state.now()
    config = state.points_config
    key = living_source_key(code, now)
    done = points.existing(db, household, key)
    if done is None:
        # 지금 실제로 나가고 있는 카드에만 응답할 수 있다. 권고는 저장하지 않고 다시 계산한다.
        resolved = await resolve_recommendation(state, db, household, now, persist=False)
        shown = {card.code for card in living_cards_for(state, resolved, now)}
        if code not in shown or code not in config.living_points:
            fail(409, "지금은 이 안내에 응답할 수 없어요.")
    granted, already = points.award(
        db,
        household,
        source_key=key,
        kind="living",
        code=code,
        points=config.living_points.get(code, 0),
        recommendation_id=None,
        now=now,
        config=config,
    )
    return LivingCardDoneOut(
        code=code,
        points_awarded=0 if already else granted,
        already_done=already,
        balance=points.balance(db, household),
    )
