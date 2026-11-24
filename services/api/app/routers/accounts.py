"""회원가입·로그인·동의 기록 (D-050).

순서: 가입(또는 로그인) → 개인정보 동의 → 알림 선택 → 주거 정보(가구 등록).
받는 것은 아이디와 비밀번호뿐이다. 이름·전화번호·이메일은 받지 않는다.
"""

from uuid import uuid4

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import accounts, participation
from app.db.models import Account, ConsentRecord
from app.db.models import Session as SessionRow
from app.domain.api import AccountIn, AccountOut, ConsentIn, ConsentOut, ErrorResponse
from app.routers.deps import (
    ACCOUNT_COOKIE,
    HOUSEHOLD_COOKIE,
    PENDING_CODE_COOKIE,
    account_from_cookie,
    fail,
    get_db,
    latest_consents,
    open_session,
    set_account_cookie,
    signer,
    utc,
)
from app.routers.participation import _cookies, _device

DB_DEP = Depends(get_db)

router = APIRouter(prefix="/api/v1", tags=["accounts"])

LOGIN_FAILED = "아이디 또는 비밀번호가 맞지 않아요."


def _consent_out(row):
    return ConsentOut(
        kind=row.kind, version=row.version, agreed=row.agreed, created_at=utc(row.created_at)
    )


def _account_out(db, account):
    consents = latest_consents(db, account.id)
    return AccountOut(
        login_id=account.login_id,
        has_household=account.household_id is not None,
        consents=[_consent_out(consents[kind]) for kind in sorted(consents)],
    )


def _require_account(request, db) -> Account:
    account = account_from_cookie(request, db)
    if account is None:
        fail(401, "로그인이 필요합니다.")
    return account


def _sign_in(db, request, response, account):
    """계정 쿠키를 심고, 가구가 이미 있으면 가구 세션도 연다."""
    account.last_login_at = request.app.state.now()
    response.delete_cookie(PENDING_CODE_COOKIE)
    set_account_cookie(request, response, account.id)
    if account.household_id:
        open_session(db, request, response, account.household_id, account_id=account.id)
    else:
        response.delete_cookie(HOUSEHOLD_COOKIE)  # 다른 가구의 세션이 남아 있지 않게
        db.commit()


@router.post(
    "/accounts",
    response_model=AccountOut,
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def sign_up(body: AccountIn, request: Request, response: Response, db: Session = DB_DEP):
    settings = request.app.state.settings
    login_id = accounts.normalize_login_id(body.login_id)
    if login_id is None:
        fail(422, "아이디는 영문 소문자·숫자·밑줄로 4~20자여야 해요.")
    if len(body.password) < accounts.PASSWORD_MIN:
        fail(422, f"비밀번호는 {accounts.PASSWORD_MIN}자 이상이어야 해요.")
    exists = db.scalar(
        select(Account.id).where(Account.mode == settings.app_mode, Account.login_id == login_id)
    )
    if exists:
        fail(409, "이미 쓰고 있는 아이디예요.")
    account = Account(
        id=str(uuid4()),
        mode=settings.app_mode,
        login_id=login_id,
        password_hash=accounts.hash_password(body.password),
        created_at=request.app.state.now(),
    )
    db.add(account)
    try:
        db.flush()
    except IntegrityError:  # 같은 아이디가 동시에 들어온 경우
        db.rollback()
        fail(409, "이미 쓰고 있는 아이디예요.")
    _sign_in(db, request, response, account)
    return _account_out(db, account)


@router.post(
    "/login",
    response_model=AccountOut,
    responses={401: {"model": ErrorResponse}, 429: {"model": ErrorResponse}},
)
def log_in(body: AccountIn, request: Request, response: Response, db: Session = DB_DEP):
    """틀린 시도는 참여 코드와 같은 방식으로 기기·IP별로 세어 잠근다.
    아이디가 없는 경우와 비밀번호가 틀린 경우를 구분해 알려 주지 않는다."""
    settings = request.app.state.settings
    now = request.app.state.now()
    limiter = request.app.state.login_limiter
    ip = participation.client_ip(request, settings.forwarded_hops)
    keys = limiter.keys(_device(request, response), ip)
    if limiter.locked(db, keys, now):
        fail(429, "잠시 후 다시 시도해 주세요.", headers=_cookies(response))
    login_id = accounts.normalize_login_id(body.login_id)
    account = (
        db.scalar(
            select(Account).where(Account.mode == settings.app_mode, Account.login_id == login_id)
        )
        if login_id
        else None
    )
    stored = account.password_hash if account else accounts.DUMMY_HASH
    if not accounts.verify_password(body.password, stored) or account is None:
        limiter.fail(db, keys, now)
        fail(401, LOGIN_FAILED, headers=_cookies(response))
    limiter.reset(db, keys)
    _sign_in(db, request, response, account)
    return _account_out(db, account)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def log_out(request: Request, response: Response, db: Session = DB_DEP):
    """이 기기의 계정 쿠키와 가구 세션을 지운다. 로그인하지 않았어도 204다."""
    try:
        sid = signer(request, "household").loads(request.cookies.get(HOUSEHOLD_COOKIE, ""))
        session = db.get(SessionRow, sid)
        if session is not None and session.revoked_at is None:
            session.revoked_at = request.app.state.now()
            db.commit()
    except Exception:  # noqa: BLE001 - 서명이 틀린 쿠키는 지우기만 하면 된다
        db.rollback()
    response.delete_cookie(HOUSEHOLD_COOKIE)
    response.delete_cookie(ACCOUNT_COOKIE)


@router.get("/account", response_model=AccountOut, responses={401: {"model": ErrorResponse}})
def get_account(request: Request, db: Session = DB_DEP):
    return _account_out(db, _require_account(request, db))


@router.post(
    "/consents",
    response_model=ConsentOut,
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse}},
)
def record_consent(body: ConsentIn, request: Request, db: Session = DB_DEP):
    """동의·철회를 한 줄씩 쌓는다. 응답의 created_at이 화면에 보일 처리 일시다."""
    account = _require_account(request, db)
    row = ConsentRecord(
        id=str(uuid4()),
        account_id=account.id,
        mode=account.mode,
        kind=body.kind.value,
        version=body.version,
        agreed=body.agreed,
        created_at=request.app.state.now(),
    )
    db.add(row)
    db.commit()
    return _consent_out(row)
