"""Shared request dependencies and signed session helpers."""

from collections.abc import Iterator
from datetime import UTC

from fastapi import HTTPException, Request
from itsdangerous import BadSignature, URLSafeTimedSerializer
from sqlalchemy.orm import Session

from app.db.models import Household
from app.db.models import Session as SessionRow
from app.settings import Settings


def utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def fail(status, message):
    raise HTTPException(status, message)


def signer(request, purpose):
    return URLSafeTimedSerializer(
        request.app.state.settings.session_secret.get_secret_value(), salt=purpose
    )


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as db:
        yield db


def current_household(request: Request) -> Household:
    settings = get_settings_dep(request)
    try:
        sid = signer(request, "household").loads(request.cookies.get("onjip_session", ""))
    except BadSignature:
        fail(401, "가구 등록이 필요합니다.")
    with request.app.state.session_factory() as db:
        session = db.get(SessionRow, sid)
        if (
            not session
            or session.revoked_at
            or session.mode != settings.app_mode
            or utc(session.expires_at) <= request.app.state.now()
        ):
            fail(401, "가구 세션이 만료되었습니다.")
        household = db.get(Household, session.household_id)
        if not household or household.mode != settings.app_mode:
            fail(401, "가구 세션을 확인할 수 없습니다.")
        return household


def require_admin(request: Request) -> None:
    settings = get_settings_dep(request)
    if not settings.admin_demo_password:
        fail(401, "담당자 로그인이 필요합니다.")
    try:
        data = signer(request, "admin").loads(
            request.cookies.get("onjip_admin", ""), max_age=settings.admin_session_ttl_s
        )
        if (
            data["mode"] != settings.app_mode
            or data["expires"] <= request.app.state.now().timestamp()
        ):
            fail(401, "담당자 세션이 만료되었습니다.")
    except (BadSignature, KeyError, TypeError):
        fail(401, "담당자 로그인이 필요합니다.")
