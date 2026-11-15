"""생활 카드 '했어요' 기록 (D-033, D-035).

포인트를 주지 않는다. 같은 카드는 한국 날짜 하루에 한 번만 기록해 실천률을 잰다.
"""

from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import Household, LivingCardEvent
from app.domain.api import ErrorResponse, LivingCardDoneOut
from app.domain.enums import LivingCardCode
from app.living import kst_date
from app.routers.deps import current_household, fail, get_db
from app.routers.home import done_today, living_cards_for, resolve_recommendation

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["living"])
AUTH = {401: {"model": ErrorResponse}}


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
    """지금 보이는 생활 카드에 '했어요'. 같은 카드는 하루에 한 번만 기록된다(중복 요청에 안전)."""
    state = request.app.state
    now = state.now()
    config = state.living_config
    if done_today(db, household, code, now):
        return LivingCardDoneOut(code=code, already_done=True)
    # 지금 실제로 나가고 있는 카드에만 응답할 수 있다. 권고는 저장하지 않고 다시 계산한다.
    resolved = await resolve_recommendation(state, db, household, now, persist=False)
    shown = {card.code for card in living_cards_for(state, resolved, now)}
    if code not in shown or code not in config.respondable_cards:
        fail(409, "지금은 이 안내에 응답할 수 없어요.")
    db.add(
        LivingCardEvent(
            id=str(uuid4()),
            household_id=household.id,
            mode=household.mode,
            code=code,
            kst_date=kst_date(now),
            living_version=config.living_version,
            created_at=now,
        )
    )
    try:
        db.commit()
    except IntegrityError:  # 같은 순간 두 번 눌렀다
        db.rollback()
        return LivingCardDoneOut(code=code, already_done=True)
    return LivingCardDoneOut(code=code, already_done=False)
