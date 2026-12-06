"""회원가입·로그인·동의 기록 (D-050).

순서: 가입(또는 로그인) → 개인정보 동의 → 알림 선택 → 주거 정보(가구 등록).
받는 것은 아이디·비밀번호·이메일(D-059)과 "만 14세 이상" 확인(D-066)이다.
이름·전화번호는 받지 않는다.
"""

import hmac
from datetime import timedelta
from uuid import uuid4

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import accounts, participation
from app.consent import ConsentDocument
from app.db.models import (
    Account,
    ActionEvent,
    ComfortFeedback,
    ConsentRecord,
    EnvironmentSnapshotRow,
    Household,
    IndoorObservation,
    LivingCardEvent,
    NotificationEvent,
    ParticipationCode,
    PasswordReset,
    PreferenceEvent,
    PushSubscription,
    RecommendationRow,
)
from app.db.models import Session as SessionRow
from app.domain.api import (
    AccountDeleteIn,
    AccountOut,
    AccountPatchIn,
    ConsentIn,
    ConsentOut,
    EmailChangeIn,
    ErrorResponse,
    LoginIn,
    PasswordResetConfirmIn,
    PasswordResetRequestIn,
    SignUpIn,
)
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
        email_masked=accounts.mask_email(account.email) if account.email else None,
        tour_seen_at=utc(account.tour_seen_at) if account.tour_seen_at else None,
        consents=[_consent_out(consents[kind]) for kind in sorted(consents)],
    )


def _require_account(request, db) -> Account:
    account = account_from_cookie(request, db)
    if account is None:
        fail(401, "로그인이 필요합니다.")
    return account


def _sign_in(db, request, response, account, *, persistent=True):
    """계정 쿠키를 심고, 가구가 이미 있으면 가구 세션도 연다.
    persistent=False(로그인 유지 끔)면 둘 다 브라우저를 닫을 때 사라지는 세션 쿠키다(D-088)."""
    account.last_login_at = request.app.state.now()
    response.delete_cookie(PENDING_CODE_COOKIE)
    set_account_cookie(request, response, account, persistent=persistent)
    if account.household_id:
        open_session(
            db,
            request,
            response,
            account.household_id,
            account_id=account.id,
            persistent=persistent,
        )
    else:
        response.delete_cookie(HOUSEHOLD_COOKIE)  # 다른 가구의 세션이 남아 있지 않게
        db.commit()


@router.post(
    "/accounts",
    response_model=AccountOut,
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def sign_up(body: SignUpIn, request: Request, response: Response, db: Session = DB_DEP):
    settings = request.app.state.settings
    if not body.age_over_14:
        # D-066: 만 14세 미만의 개인정보는 법정대리인 동의 없이 받지 않는다.
        fail(422, "만 14세 이상만 가입할 수 있어요. 만 14세 미만이라면 보호자가 가입해 주세요.")
    login_id = accounts.normalize_login_id(body.login_id)
    if login_id is None:
        fail(422, "아이디는 영문 소문자·숫자·밑줄로 4~20자여야 해요.")
    password_error = accounts.password_error(body.password, login_id)
    if password_error:
        fail(422, password_error)
    email = accounts.normalize_email(body.email)
    if email is None:
        fail(422, "이메일 주소를 다시 확인해 주세요.")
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
        email=email,
        age_confirmed_at=request.app.state.now(),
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
def log_in(body: LoginIn, request: Request, response: Response, db: Session = DB_DEP):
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
    _sign_in(db, request, response, account, persistent=body.remember)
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


@router.patch(
    "/account",
    response_model=AccountOut,
    responses={401: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def patch_account(body: AccountPatchIn, request: Request, db: Session = DB_DEP):
    """가이드(투어)를 봤다고 계정에 남긴다(D-088). 처음 남긴 시각을 지키고, 되돌리지 않는다."""
    account = _require_account(request, db)
    if body.tour_seen and account.tour_seen_at is None:
        account.tour_seen_at = request.app.state.now()
        db.commit()
    return _account_out(db, account)


@router.put(
    "/account/email",
    response_model=AccountOut,
    responses={401: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def change_email(body: EmailChangeIn, request: Request, db: Session = DB_DEP):
    """이메일을 넣거나 바꾼다. 로그인한 상태에서도 현재 비밀번호를 다시 확인한다."""
    account = _require_account(request, db)
    if not accounts.verify_password(body.password, account.password_hash):
        fail(401, "비밀번호가 맞지 않아요.")
    email = accounts.normalize_email(body.email)
    if email is None:
        fail(422, "이메일 주소를 다시 확인해 주세요.")
    account.email = email
    db.commit()
    return _account_out(db, account)


@router.post("/password-reset", status_code=status.HTTP_204_NO_CONTENT, responses={429: {}})
def request_password_reset(
    body: PasswordResetRequestIn, request: Request, response: Response, db: Session = DB_DEP
):
    """아이디와 이메일이 맞으면 재설정 안내를 메일로 보낸다.

    맞든 틀리든 응답은 같다(아이디·이메일이 등록돼 있는지 알려 주지 않는다).
    요청 횟수는 로그인 실패와 같은 방식으로 기기·IP별로 센다.
    """
    state = request.app.state
    settings = state.settings
    now = state.now()
    limiter = state.login_limiter
    ip = participation.client_ip(request, settings.forwarded_hops)
    keys = limiter.keys(_device(request, response), ip)
    if limiter.locked(db, keys, now):
        fail(429, "잠시 후 다시 시도해 주세요.", headers=_cookies(response))
    limiter.fail(db, keys, now)  # 요청 자체를 센다. 성공해도 지우지 않는다
    login_id = accounts.normalize_login_id(body.login_id)
    email = accounts.normalize_email(body.email)
    mailer = getattr(state, "mailer", None)
    if login_id is None or email is None or mailer is None:
        return
    account = db.scalar(
        select(Account).where(Account.mode == settings.app_mode, Account.login_id == login_id)
    )
    if account is None or account.email is None:
        return
    if not hmac.compare_digest(account.email, email):
        return
    token = accounts.new_reset_token()
    db.add(
        PasswordReset(
            id=str(uuid4()),
            account_id=account.id,
            mode=account.mode,
            token_hash=accounts.reset_token_hash(settings, token),
            created_at=now,
            expires_at=now + timedelta(minutes=accounts.RESET_TTL_MIN),
        )
    )
    db.commit()
    mailer(
        to=account.email,
        subject="[시온] 비밀번호 재설정 안내",
        body=(
            "시온 비밀번호 재설정을 요청하셨어요.\n"
            "아래 코드를 재설정 화면에 입력해 주세요. "
            f"{accounts.RESET_TTL_MIN}분 동안만 쓸 수 있어요.\n\n"
            f"{token}\n\n"
            "요청하신 적이 없다면 이 메일을 무시해 주세요. 비밀번호는 바뀌지 않아요."
        ),
    )


@router.post(
    "/password-reset/confirm",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={400: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def confirm_password_reset(body: PasswordResetConfirmIn, request: Request, db: Session = DB_DEP):
    """메일로 받은 코드로 새 비밀번호를 정한다.

    코드는 한 번만 쓸 수 있고, 쓰면 기존 로그인은 모두 끊긴다.
    """
    state = request.app.state
    now = state.now()
    row = db.scalar(
        select(PasswordReset).where(
            PasswordReset.token_hash == accounts.reset_token_hash(state.settings, body.token),
            PasswordReset.mode == state.settings.app_mode,
        )
    )
    if row is None or row.used_at is not None or utc(row.expires_at) <= now:
        fail(400, "재설정 코드가 맞지 않거나 시간이 지났어요. 다시 요청해 주세요.")
    account = db.get(Account, row.account_id)
    # D-081: 가입과 같은 작성 규칙. 코드가 맞는 것을 확인한 뒤에 본다(아이디가 들어갔는지 보려면
    # 계정을 알아야 하고, 코드가 틀린 요청에는 규칙 안내 대신 코드 오류만 알린다).
    # 규칙에 걸리면 코드는 쓰지 않은 채 남는다.
    password_error = accounts.password_error(body.new_password, account.login_id)
    if password_error:
        fail(422, password_error)
    account.password_hash = accounts.hash_password(body.new_password)
    row.used_at = now
    # 이 계정으로 열린 세션을 모두 끊고, 아직 쓰지 않은 다른 재설정 코드도 못 쓰게 한다.
    for session in db.scalars(
        select(SessionRow).where(
            SessionRow.account_id == account.id, SessionRow.revoked_at.is_(None)
        )
    ):
        session.revoked_at = now
    for other in db.scalars(
        select(PasswordReset).where(
            PasswordReset.account_id == account.id, PasswordReset.used_at.is_(None)
        )
    ):
        other.used_at = now
    db.commit()


@router.get("/consent-document", response_model=ConsentDocument)
def get_consent_document(request: Request):
    """동의 화면에 보일 내용(목적, 항목, 보유 기간, 거부 권리)과 버전. 로그인 전에도 볼 수 있다."""
    return request.app.state.consent_document


def erase_account(db, account) -> None:
    """D-060 탈퇴: 계정과 그 가구의 기록을 모두 지운다. 다른 가구의 기록은 건드리지 않는다."""
    household_id = account.household_id
    if household_id is not None:
        for model in (ActionEvent, ComfortFeedback, NotificationEvent):
            db.execute(delete(model).where(model.household_id == household_id))
        for model in (
            RecommendationRow,
            IndoorObservation,
            EnvironmentSnapshotRow,
            PushSubscription,
            LivingCardEvent,
            PreferenceEvent,
        ):
            db.execute(delete(model).where(model.household_id == household_id))
        db.execute(delete(SessionRow).where(SessionRow.household_id == household_id))
        db.execute(delete(ParticipationCode).where(ParticipationCode.household_id == household_id))
    db.execute(delete(SessionRow).where(SessionRow.account_id == account.id))
    db.execute(delete(PasswordReset).where(PasswordReset.account_id == account.id))
    db.execute(delete(ConsentRecord).where(ConsentRecord.account_id == account.id))
    db.execute(update(Account).where(Account.id == account.id).values(household_id=None))
    db.execute(delete(Account).where(Account.id == account.id))
    if household_id is not None:
        db.execute(delete(Household).where(Household.id == household_id))


@router.post(
    "/account/delete",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={401: {"model": ErrorResponse}},
)
def delete_account(
    body: AccountDeleteIn, request: Request, response: Response, db: Session = DB_DEP
):
    """회원 탈퇴. 현재 비밀번호를 다시 확인한 뒤 계정·가구 정보·이용 기록을 바로 지운다.

    되돌릴 수 없다. 동의 문서의 '보유 기간: 탈퇴 시까지, 탈퇴하면 바로 지움'을 지키는 경로다.
    """
    account = _require_account(request, db)
    if not accounts.verify_password(body.password, account.password_hash):
        fail(401, "비밀번호가 맞지 않아요.")
    erase_account(db, account)
    db.commit()
    response.delete_cookie(HOUSEHOLD_COOKIE)
    response.delete_cookie(ACCOUNT_COOKIE)


@router.post(
    "/consents",
    response_model=ConsentOut,
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse}},
)
def record_consent(body: ConsentIn, request: Request, db: Session = DB_DEP):
    """동의·철회를 한 줄씩 쌓는다. 응답의 created_at이 화면에 보일 처리 일시다."""
    account = _require_account(request, db)
    current = request.app.state.consent_document.version
    if body.kind.value == "privacy" and body.agreed and body.version != current:
        # 화면이 옛 문서를 보여 주고 받은 동의다. 지금 문서를 다시 보여 주고 받아야 한다.
        fail(409, "동의 내용이 바뀌었어요. 다시 확인해 주세요.")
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
