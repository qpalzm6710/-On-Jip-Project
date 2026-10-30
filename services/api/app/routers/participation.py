"""POST /session: enter a participation code (live requires one to use the site)."""

from uuid import uuid4

from fastapi import APIRouter, Depends, Request, Response, status
from itsdangerous import BadSignature
from sqlalchemy.orm import Session

from app import participation
from app.db.models import ParticipationCode
from app.domain.api import ErrorResponse, ParticipationCodeIn
from app.routers.deps import (
    DEVICE_COOKIE,
    HOUSEHOLD_COOKIE,
    PENDING_CODE_COOKIE,
    fail,
    get_db,
    open_session,
    signer,
)

DB_DEP = Depends(get_db)

router = APIRouter(prefix="/api/v1", tags=["session"])


def pending_code(request, db):
    """Code entered on this device that has no household yet (setup steps still to come)."""
    settings = request.app.state.settings
    try:
        data = signer(request, "code").loads(
            request.cookies.get(PENDING_CODE_COOKIE, ""), max_age=settings.code_pending_ttl_s
        )
        row = db.get(ParticipationCode, data["id"])
    except (BadSignature, KeyError, TypeError):
        return None
    if (
        row is None
        or row.mode != settings.app_mode
        or row.revoked_at is not None
        or row.household_id is not None
    ):
        return None
    return row


def _cookies(response):
    """Cookies set so far, kept on an error response (the device id must stick)."""
    return {k: v for k, v in response.headers.items() if k == "set-cookie"}


def _device(request, response):
    """This browser's id for counting wrong codes; issued on first use."""
    settings = request.app.state.settings
    try:
        return signer(request, "device").loads(request.cookies.get(DEVICE_COOKIE, ""))
    except BadSignature:
        device = uuid4().hex
    response.set_cookie(
        DEVICE_COOKIE,
        signer(request, "device").dumps(device),
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=365 * 24 * 3600,
    )
    return device


@router.post(
    "/session",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={401: {"model": ErrorResponse}, 429: {"model": ErrorResponse}},
)
def enter_code(
    body: ParticipationCodeIn, request: Request, response: Response, db: Session = DB_DEP
):
    """Correct code → household session cookie, or a short-lived code cookie when the household
    is not set up yet. The response carries nothing else (e.g. whether a household exists)."""
    settings = request.app.state.settings
    now = request.app.state.now()
    limiter = request.app.state.login_limiter
    ip = participation.client_ip(request, settings.forwarded_hops)
    keys = limiter.keys(_device(request, response), ip)
    if limiter.locked(db, keys, now):
        fail(429, "잠시 후 다시 시도해 주세요.", headers=_cookies(response))
    row = participation.find(db, settings, body.code)
    if row is None:
        limiter.fail(db, keys, now)
        fail(
            401,
            "코드를 찾지 못했어요. 안내문의 코드를 다시 확인해 주세요.",
            headers=_cookies(response),
        )
    limiter.reset(db, keys)
    row.last_used_at = now
    if row.household_id:
        response.delete_cookie(PENDING_CODE_COOKIE)
        open_session(db, request, response, row.household_id, code_id=row.id)
        return
    db.commit()
    response.delete_cookie(HOUSEHOLD_COOKIE)  # a code for a new household replaces any old one
    response.set_cookie(
        PENDING_CODE_COOKIE,
        signer(request, "code").dumps({"id": row.id}),
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.code_pending_ttl_s,
    )
