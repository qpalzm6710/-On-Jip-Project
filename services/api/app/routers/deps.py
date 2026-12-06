"""Shared request dependencies and signed session helpers."""

import hashlib
from collections.abc import Iterator
from datetime import UTC, timedelta
from uuid import uuid4

from fastapi import HTTPException, Request
from itsdangerous import BadSignature, URLSafeTimedSerializer
from sqlalchemy.orm import Session

from app.db.models import Account, ConsentRecord, Household
from app.db.models import Session as SessionRow
from app.domain.enums import Mode
from app.settings import Settings

HOUSEHOLD_COOKIE = "onjip_session"
PENDING_CODE_COOKIE = "onjip_code"
# Random id per browser, only used to count wrong participation codes per device.
DEVICE_COOKIE = "onjip_device"
# D-050: 로그인한 계정. 가구 정보를 넣기 전에도, 동의를 기록할 때도 이 쿠키로 계정을 안다.
ACCOUNT_COOKIE = "onjip_account"


def utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def fail(status, message, headers=None):
    raise HTTPException(status, message, headers=headers)


def signer(request, purpose):
    return URLSafeTimedSerializer(
        request.app.state.settings.session_secret.get_secret_value(), salt=purpose
    )


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as db:
        yield db


def open_session(
    db, request, response, household_id, code_id=None, account_id=None, *, persistent=True
):
    """Store a new household session, commit, and set its signed cookie.

    persistent=False 면 브라우저를 닫을 때 사라지는 세션 쿠키로 심는다(로그인 유지 끔, D-088).
    """
    settings = request.app.state.settings
    now = request.app.state.now()
    session = SessionRow(
        id=uuid4().hex,
        household_id=household_id,
        mode=settings.app_mode,
        code_id=code_id,
        account_id=account_id,
        created_at=now,
        expires_at=now + timedelta(seconds=settings.session_ttl_s),
    )
    db.add(session)
    db.commit()
    response.set_cookie(
        HOUSEHOLD_COOKIE,
        signer(request, "household").dumps(session.id),
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.session_ttl_s if persistent else None,
    )


def current_household(request: Request) -> Household:
    settings = get_settings_dep(request)
    try:
        sid = signer(request, "household").loads(request.cookies.get(HOUSEHOLD_COOKIE, ""))
    except BadSignature:
        fail(401, "가구 등록이 필요합니다.")
    with request.app.state.session_factory() as db:
        session = db.get(SessionRow, sid)
        if (
            not session
            or session.revoked_at
            or session.mode != settings.app_mode
            or utc(session.expires_at) <= request.app.state.now()
            # live: only sessions opened with a participation code or an account (D-050)
            or (
                settings.app_mode == Mode.LIVE
                and session.code_id is None
                and session.account_id is None
            )
        ):
            fail(401, "가구 세션이 만료되었습니다.")
        household = db.get(Household, session.household_id)
        if not household or household.mode != settings.app_mode:
            fail(401, "가구 세션을 확인할 수 없습니다.")
        return household


def _password_stamp(account) -> str:
    """비밀번호가 바뀌면 달라지는 값. 계정 쿠키에 넣어, 비밀번호를 바꾸면 옛 쿠키가 죽게 한다."""
    return hashlib.sha256(account.password_hash.encode()).hexdigest()[:16]


def set_account_cookie(request, response, account, *, persistent=True):
    """계정 쿠키를 심는다. persistent=False(로그인 유지 끔, D-088)면 세션 쿠키로 심고,
    그 사실을 쿠키 안에 적어 둔다(뒤이어 여는 가구 세션도 같은 방식으로 심기 위해서다).
    세션 쿠키여도 서버가 받아 주는 기간의 상한은 SESSION_TTL_S 그대로다."""
    settings = request.app.state.settings
    data = {"id": account.id, "v": _password_stamp(account)}
    if not persistent:
        data["s"] = 1
    response.set_cookie(
        ACCOUNT_COOKIE,
        signer(request, "account").dumps(data),
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.session_ttl_s if persistent else None,
    )


def account_cookie_persistent(request) -> bool:
    """이 기기의 계정 쿠키가 '로그인 유지'로 심은 것인가. 읽을 수 없으면 True(기본)."""
    try:
        data = signer(request, "account").loads(
            request.cookies.get(ACCOUNT_COOKIE, ""),
            max_age=request.app.state.settings.session_ttl_s,
        )
    except BadSignature:
        return True
    return not (isinstance(data, dict) and data.get("s"))


def account_from_cookie(request, db) -> Account | None:
    """이 기기에 로그인한 계정. 없거나 만료됐거나 다른 모드의 계정이면 None."""
    settings = request.app.state.settings
    try:
        data = signer(request, "account").loads(
            request.cookies.get(ACCOUNT_COOKIE, ""), max_age=settings.session_ttl_s
        )
    except BadSignature:
        return None
    if not isinstance(data, dict) or not isinstance(data.get("id"), str):
        return None
    account = db.get(Account, data["id"])
    if account is None or account.mode != settings.app_mode:
        return None
    if data.get("v") != _password_stamp(account):  # 비밀번호가 바뀐 뒤의 옛 쿠키
        return None
    return account


def latest_consents(db, account_id) -> dict[str, ConsentRecord]:
    """종류별 가장 최근 동의 기록."""
    rows = db.query(ConsentRecord).filter(ConsentRecord.account_id == account_id)
    latest: dict[str, ConsentRecord] = {}
    for row in rows.order_by(ConsentRecord.created_at.asc(), ConsentRecord.id.asc()):
        latest[row.kind] = row
    return latest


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
