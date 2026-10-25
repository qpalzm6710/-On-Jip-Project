import hmac

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import ActionEvent, ComfortFeedback, Household, RecommendationRow
from app.domain.api import AdminLoginIn, AdminSummary, ErrorResponse
from app.domain.enums import ActionResponse, ComfortFeeling
from app.routers.deps import fail, get_db, require_admin, signer

DB_DEP = Depends(get_db)
ADMIN_DEP = Depends(require_admin)

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])


@router.post(
    "/session", status_code=status.HTTP_204_NO_CONTENT, responses={401: {"model": ErrorResponse}}
)
def admin_login(body: AdminLoginIn, request: Request, response: Response):
    settings = request.app.state.settings
    password = settings.admin_demo_password
    if not password or not hmac.compare_digest(
        body.password.encode(), password.get_secret_value().encode()
    ):
        fail(401, "비밀번호를 확인해 주세요.")
    token = signer(request, "admin").dumps(
        {
            "mode": settings.app_mode,
            "expires": request.app.state.now().timestamp() + settings.admin_session_ttl_s,
        }
    )
    response.set_cookie(
        "onjip_admin",
        token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.admin_session_ttl_s,
    )


@router.get("/summary", response_model=AdminSummary, responses={401: {"model": ErrorResponse}})
def admin_summary(request: Request, db: Session = DB_DEP, authorized: None = ADMIN_DEP):
    mode = request.app.state.settings.app_mode

    def count(model):
        return db.scalar(select(func.count()).select_from(model).where(model.mode == mode))

    def grouped(model, field, enum):
        counts = dict(
            db.execute(select(field, func.count()).where(model.mode == mode).group_by(field)).all()
        )
        return {key: counts.get(key, 0) for key in enum}

    actions = grouped(ActionEvent, ActionEvent.response, ActionResponse)
    comfort = grouped(ComfortFeedback, ComfortFeedback.feeling, ComfortFeeling)
    return AdminSummary(
        mode=mode,
        household_count=count(Household),
        recommendation_count=count(RecommendationRow),
        action_count=sum(actions.values()),
        action_by_response=actions,
        difficult_count=actions[ActionResponse.DIFFICULT],
        comfort_count=sum(comfort.values()),
        comfort_by_feeling=comfort,
        generated_at=request.app.state.now(),
    )
