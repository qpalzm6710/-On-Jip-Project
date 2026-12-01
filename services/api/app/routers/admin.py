import hmac
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import participation
from app.db.models import (
    ActionEvent,
    ComfortFeedback,
    Household,
    LivingCardEvent,
    ParticipationCode,
    RecommendationRow,
)
from app.db.models import Session as SessionRow
from app.domain.api import (
    AdminCodeIn,
    AdminCodeIssued,
    AdminCodeList,
    AdminCodeRow,
    AdminCount,
    AdminLoginIn,
    AdminPeriodStats,
    AdminRecentRecords,
    AdminRecord,
    AdminSummary,
    AdminThermalBucket,
    AdminThermalInsights,
    ErrorResponse,
)
from app.domain.enums import (
    ActionResponse,
    CodeStatus,
    ComfortFeeling,
    DifficultReason,
    LivingCardCode,
    RecommendationStatus,
)
from app.routers.deps import fail, get_db, require_admin, signer, utc

DB_DEP = Depends(get_db)
ADMIN_DEP = Depends(require_admin)
KST = timezone(timedelta(hours=9))  # Asia/Seoul has no DST; Windows may lack tzdata
UNKNOWN_DONG = "동네 모름"

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])


def day_start(now: datetime) -> datetime:
    """Asia/Seoul midnight of `now`, as an aware UTC datetime (QA D2)."""
    local = now.astimezone(KST)
    return local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(now.tzinfo)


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


def _active(model):
    return model.status != RecommendationStatus.SUPERSEDED


def _since(field, start):
    return () if start is None else (field >= start,)


def _counts(db, mode, start=None):
    """Counts for this mode, optionally restricted to created_at >= start."""

    def count(model, *where):
        return db.scalar(select(func.count()).select_from(model).where(model.mode == mode, *where))

    def grouped(model, field, enum, *where):
        counts = dict(
            db.execute(
                select(field, func.count()).where(model.mode == mode, *where).group_by(field)
            ).all()
        )
        return {key: counts.get(key, 0) for key in enum}

    rec_where = (_active(RecommendationRow), *_since(RecommendationRow.created_at, start))
    action_where = _since(ActionEvent.created_at, start)
    comfort_where = _since(ComfortFeedback.created_at, start)
    actions = grouped(ActionEvent, ActionEvent.response, ActionResponse, *action_where)
    reasons = grouped(
        ActionEvent,
        ActionEvent.reason,
        DifficultReason,
        ActionEvent.response == ActionResponse.DIFFICULT,
        *action_where,
    )
    comfort = grouped(ComfortFeedback, ComfortFeedback.feeling, ComfortFeeling, *comfort_where)
    # D-043: 생활 카드 '했어요'. 실천률을 보려고 남기는 기록이다(D-035).
    living_where = _since(LivingCardEvent.created_at, start)
    living = grouped(LivingCardEvent, LivingCardEvent.code, LivingCardCode, *living_where)
    return {
        "recommendation_count": count(RecommendationRow, *rec_where),
        "action_count": sum(actions.values()),
        "action_by_response": actions,
        "difficult_count": actions[ActionResponse.DIFFICULT],
        "difficult_by_reason": reasons,
        "comfort_count": sum(comfort.values()),
        "comfort_by_feeling": comfort,
        "living_done_count": sum(living.values()),
        "living_done_by_card": living,
    }


def _active_households(db, mode, start):
    """Household ids with a non-superseded recommendation or any answer since start."""
    ids = set(
        db.scalars(
            select(RecommendationRow.household_id).where(
                RecommendationRow.mode == mode,
                _active(RecommendationRow),
                RecommendationRow.created_at >= start,
            )
        )
    )
    for model in (ActionEvent, ComfortFeedback):
        ids |= set(
            db.scalars(
                select(model.household_id).where(model.mode == mode, model.created_at >= start)
            )
        )
    return ids


def _pseudonyms(db, mode):
    """Stable 'H-01', 'H-02'… by registration order within the mode. Not the real id."""
    ids = db.scalars(
        select(Household.id)
        .where(Household.mode == mode)
        .order_by(Household.created_at, Household.id)
    ).all()
    return {hid: f"H-{n:02d}" for n, hid in enumerate(ids, start=1)}


def _dong_label(request, dong_code):
    region = request.app.state.registry.get(dong_code)
    return region.eupmyeondong if region else None


@router.get("/summary", response_model=AdminSummary, responses={401: {"model": ErrorResponse}})
def admin_summary(request: Request, db: Session = DB_DEP, authorized: None = ADMIN_DEP):
    mode = request.app.state.settings.app_mode
    now = request.app.state.now()
    start = day_start(now)
    total = _counts(db, mode)
    total.pop("difficult_by_reason")
    today_ids = _active_households(db, mode, start)
    by_dong: dict[str, int] = {}
    for household in db.scalars(select(Household).where(Household.id.in_(today_ids))):
        label = _dong_label(request, household.dong_code) or UNKNOWN_DONG
        by_dong[label] = by_dong.get(label, 0) + 1
    return AdminSummary(
        mode=mode,
        household_count=db.scalar(
            select(func.count()).select_from(Household).where(Household.mode == mode)
        ),
        **total,
        today=AdminPeriodStats(
            start=start,
            household_count=len(today_ids),
            households_by_dong=[
                AdminCount(label=label, count=count)
                for label, count in sorted(by_dong.items(), key=lambda kv: (-kv[1], kv[0]))
            ],
            **_counts(db, mode, start),
        ),
        generated_at=now,
    )


@router.get(
    "/recent-records",
    response_model=AdminRecentRecords,
    responses={401: {"model": ErrorResponse}},
)
def admin_recent_records(
    request: Request,
    limit: int = Query(default=20, ge=1, le=100),
    only_difficult: bool = False,
    db: Session = DB_DEP,
    authorized: None = ADMIN_DEP,
):
    """QA D2: latest recommendation per household active today (Asia/Seoul), newest first."""
    mode = request.app.state.settings.app_mode
    start = day_start(request.app.state.now())
    names = _pseudonyms(db, mode)
    rows = []
    for household_id in _active_households(db, mode, start):
        rec = db.scalar(
            select(RecommendationRow)
            .where(
                RecommendationRow.household_id == household_id,
                RecommendationRow.mode == mode,
                _active(RecommendationRow),
            )
            .order_by(RecommendationRow.created_at.desc(), RecommendationRow.id.desc())
            .limit(1)
        )
        if rec is None:
            continue

        def last(model, rec_id=rec.id):
            return db.scalar(
                select(model)
                .where(model.recommendation_id == rec_id, model.mode == mode)
                .order_by(model.created_at.desc(), model.id.desc())
                .limit(1)
            )

        action, comfort = last(ActionEvent), last(ComfortFeedback)
        if only_difficult and (action is None or action.response != ActionResponse.DIFFICULT):
            continue
        household = db.get(Household, household_id)
        times = [utc(rec.created_at)] + [utc(e.created_at) for e in (action, comfort) if e]
        rows.append(
            AdminRecord(
                household=names.get(household_id, "H-?"),
                dong_label=_dong_label(request, household.dong_code),
                action_code=rec.action_code,
                response=action.response if action else None,
                reason=action.reason if action else None,
                feeling=comfort.feeling if comfort else None,
                occurred_at=max(times),
            )
        )
    rows.sort(key=lambda r: (r.occurred_at, r.household), reverse=True)
    return AdminRecentRecords(mode=mode, period_start=start, items=rows[:limit])


@router.get("/codes", response_model=AdminCodeList, responses={401: {"model": ErrorResponse}})
def admin_codes(request: Request, db: Session = DB_DEP, authorized: None = ADMIN_DEP):
    """Who has a working participation code. Codes themselves are never listed."""
    mode = request.app.state.settings.app_mode
    names = _pseudonyms(db, mode)
    live_codes = db.scalars(
        select(ParticipationCode)
        .where(ParticipationCode.mode == mode, ParticipationCode.revoked_at.is_(None))
        .order_by(ParticipationCode.created_at.desc(), ParticipationCode.id)
    ).all()
    by_household = {c.household_id: c for c in live_codes if c.household_id}
    items = []
    for household in db.scalars(
        select(Household).where(Household.mode == mode).order_by(Household.created_at, Household.id)
    ):
        code = by_household.get(household.id)
        items.append(
            AdminCodeRow(
                code_id=code.id if code else None,
                household=names[household.id],
                dong_label=_dong_label(request, household.dong_code),
                status=CodeStatus.ACTIVE if code else CodeStatus.NONE,
                issued_at=utc(code.created_at) if code else None,
                last_used_at=utc(code.last_used_at) if code and code.last_used_at else None,
            )
        )
    items += [
        AdminCodeRow(
            code_id=code.id,
            household=None,
            dong_label=None,
            status=CodeStatus.UNUSED,
            issued_at=utc(code.created_at),
            last_used_at=utc(code.last_used_at) if code.last_used_at else None,
        )
        for code in live_codes
        if code.household_id is None
    ]
    return AdminCodeList(mode=mode, items=items)


@router.post(
    "/codes",
    response_model=AdminCodeIssued,
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
)
def admin_issue_code(
    body: AdminCodeIn,
    request: Request,
    response: Response,
    db: Session = DB_DEP,
    authorized: None = ADMIN_DEP,
):
    """Issue a code; re-issuing blocks the previous code at once and signs out every device of
    that household (a lost code may be in someone else's hands). Records stay."""
    settings = request.app.state.settings
    mode, now = settings.app_mode, request.app.state.now()
    if body.household and body.replaces:
        fail(422, "가구와 바꿀 코드 중 하나만 고를 수 있어요.")
    household_id, ended = None, 0
    if body.household:
        ids = {name: hid for hid, name in _pseudonyms(db, mode).items()}
        household_id = ids.get(body.household) or fail(404, "가구를 찾지 못했어요.")
        old_codes = select(ParticipationCode).where(
            ParticipationCode.household_id == household_id,
            ParticipationCode.revoked_at.is_(None),
        )
        for old in db.scalars(old_codes):
            old.revoked_at = now
        sessions = select(SessionRow).where(
            SessionRow.household_id == household_id, SessionRow.revoked_at.is_(None)
        )
        for session in db.scalars(sessions):
            ended += utc(session.expires_at) > now
            session.revoked_at = now
    elif body.replaces:
        old = db.get(ParticipationCode, body.replaces)
        if old is None or old.mode != mode or old.revoked_at or old.household_id:
            fail(404, "바꿀 코드를 찾지 못했어요.")
        old.revoked_at = now
    row, code = participation.issue(db, settings, now, household_id)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return AdminCodeIssued(
        code=code,
        code_id=row.id,
        household=body.household,
        issued_at=utc(row.created_at),
        sessions_ended=ended,
    )


@router.get(
    "/thermal-insights",
    response_model=AdminThermalInsights,
    responses={401: {"model": ErrorResponse}},
)
def admin_thermal_insights(request: Request, db: Session = DB_DEP, authorized: None = ADMIN_DEP):
    """주거유형·준공연대별 체감 응답 익명 집계 (정책 기초 자료 환류용, D-077).

    가구 식별자는 응답에 넣지 않는다. 가구 수가 설정값(insight_min_households)보다 적은 칸은
    숫자를 숨기고 숨긴 칸 수만 알린다. 준공연대는 추정과 같은 순서로 정한다(연결 건물 → 직접 입력).
    """
    from app.indoor_estimate import era_of

    state = request.app.state
    mode = state.settings.app_mode
    min_households = state.settings.insight_min_households
    rows = db.execute(
        select(Household, ComfortFeedback.feeling)
        .join(ComfortFeedback, ComfortFeedback.household_id == Household.id)
        .where(Household.mode == mode, ComfortFeedback.mode == mode)
    ).all()

    grouped: dict[tuple[str, str], dict] = {}
    for household, feeling in rows:
        era = era_of(household, getattr(state, "building_index", None)) or "unknown"
        housing = household.housing_type
        h_label = str(housing.value if hasattr(housing, "value") else housing)
        bucket = grouped.setdefault(
            (h_label, era), {"households": set(), "hot": 0, "ok": 0, "cold": 0}
        )
        bucket["households"].add(household.id)
        f_val = feeling.value if hasattr(feeling, "value") else str(feeling)
        if f_val in ("hot", "ok", "cold"):
            bucket[f_val] += 1

    buckets: list[AdminThermalBucket] = []
    total_comfort = 0
    suppressed = 0
    for (h_label, era), stats in sorted(
        grouped.items(),
        key=lambda kv: (-(kv[1]["hot"] + kv[1]["ok"] + kv[1]["cold"]), kv[0]),
    ):
        cnt = stats["hot"] + stats["ok"] + stats["cold"]
        total_comfort += cnt
        if len(stats["households"]) < min_households:
            suppressed += 1
            continue
        buckets.append(
            AdminThermalBucket(
                housing_type=h_label,
                built_era=era,
                household_count=len(stats["households"]),
                comfort_count=cnt,
                hot_count=stats["hot"],
                ok_count=stats["ok"],
                cold_count=stats["cold"],
                hot_rate=round(stats["hot"] / cnt, 3) if cnt else None,
            )
        )

    return AdminThermalInsights(
        mode=mode,
        total_comfort_count=total_comfort,
        min_households=min_households,
        suppressed_bucket_count=suppressed,
        buckets=buckets,
        policy_note=(
            "가구 식별자 없이 주거유형과 준공연대 단위로 묶은 체감 응답입니다. "
            f"가구가 {min_households}곳보다 적은 묶음은 누구 응답인지 드러날 수 있어 "
            "숫자를 숨겼습니다. "
            "응답한 가구만 모은 값이라 지역 전체를 대표하지 않습니다. 표본이 쌓이면 노후 주택 등 "
            "실내 더위 취약 유형을 살피는 참고 자료로 쓸 수 있습니다."
        ),
        generated_at=state.now(),
    )
