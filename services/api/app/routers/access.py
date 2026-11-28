"""Optional team gate, independent of household and administrator authentication."""

import hashlib
import hmac
from urllib.parse import parse_qs, urlsplit

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse
from itsdangerous import BadSignature
from starlette.concurrency import run_in_threadpool

from app.participation import client_ip
from app.routers.deps import signer
from app.routers.participation import _device

router = APIRouter(include_in_schema=False)
ACCESS_COOKIE = "onjip_access"
TICK_PATH = "/api/v1/internal/tick"
SECURITY_HEADERS = {
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; font-src 'self'; connect-src 'self'; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    ),
    "Cache-Control": "no-store",
}


def access_token(request):
    settings = request.app.state.settings
    return hmac.new(
        settings.session_secret.get_secret_value().encode(),
        (
            str(settings.app_mode) + ":access:" + settings.live_access_password.get_secret_value()
        ).encode(),
        hashlib.sha256,
    ).hexdigest()


def allowed(request):
    settings = request.app.state.settings
    if not settings.live_access_password:
        return True
    try:
        token = signer(request, "team-access").loads(
            request.cookies.get(ACCESS_COOKIE, ""), max_age=settings.access_session_ttl_s
        )
        return isinstance(token, str) and hmac.compare_digest(token, access_token(request))
    except BadSignature:
        return False


def password_page(message="팀 접근 비밀번호를 입력해 주세요.", status_code=200):
    # Colors and radii match apps/web/src/styles/tokens.css. No script or external asset.
    return HTMLResponse(
        '<!doctype html><html lang="ko"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta name="robots" content="noindex,nofollow"><title>시온 팀 접근</title>'
        "<style>:root{--v3-bg-muted:#f4f5f7;--v3-bg-surface:#fff;"
        "--v3-text-strong:#1c1c1e;--v3-radius-md:16px}"
        "body{margin:0;background:var(--v3-bg-muted);color:var(--v3-text-strong);"
        "font:1rem/1.6 system-ui,sans-serif}main{max-width:400px;margin:10vh auto;"
        "padding:24px;background:var(--v3-bg-surface);border-radius:24px}"
        "input,button{box-sizing:border-box;width:100%;min-height:48px;padding:12px;"
        "margin:8px 0;border:1px solid #d3d6dc;border-radius:var(--v3-radius-md);font:inherit}"
        "button{background:var(--v3-text-strong);color:white;cursor:pointer}"
        ":focus-visible{outline:3px solid #13235e;outline-offset:2px}</style>"
        '<main><h1>시온 팀 접근</h1><p role="status">' + message + "</p>"
        '<form method="post" action="/access"><label for="password">팀 접근 비밀번호</label>'
        '<input id="password" name="password" type="password" autocomplete="current-password" '
        'required maxlength="1024"><button type="submit">들어가기</button></form></main></html>',
        status_code=status_code,
    )


def authenticate(request, password):
    state = request.app.state
    settings = state.settings
    response = RedirectResponse("/start", status_code=303)
    device = _device(request, response)
    limiter = state.login_limiter
    # Purpose-separated hashes in the existing persistent login_failures table.
    keys = [
        (limiter._hash("access-device", device), settings.login_max_failures),
        (
            limiter._hash("access-ip", client_ip(request, settings.forwarded_hops)),
            settings.login_ip_max_failures,
        ),
    ]
    with state.session_factory() as db:
        if limiter.locked(db, keys, state.now()):
            result = password_page("잠시 후 다시 시도해 주세요.", 429)
        elif not hmac.compare_digest(
            password.encode(), settings.live_access_password.get_secret_value().encode()
        ):
            limiter.fail(db, keys, state.now())
            result = password_page("비밀번호를 확인해 주세요.", 401)
        else:
            limiter.reset(db, keys)
            db.commit()
            response.set_cookie(
                ACCESS_COOKIE,
                signer(request, "team-access").dumps(access_token(request)),
                max_age=settings.access_session_ttl_s,
                secure=settings.cookie_secure,
                httponly=True,
                samesite="lax",
            )
            return response
    for name, value in response.headers.items():
        if name == "set-cookie":
            result.headers.append(name, value)
    return result


@router.post("/access")
async def enter(request: Request):
    if not request.app.state.settings.live_access_password:
        return RedirectResponse("/start", status_code=303)
    origin = request.headers.get("origin")
    if origin and urlsplit(origin).netloc != request.headers.get("host"):
        return password_page("같은 사이트에서 다시 시도해 주세요.", 403)
    if request.headers.get("content-type", "").split(";")[0] != "application/x-www-form-urlencoded":
        return password_page("입력 형식을 확인해 주세요.", 422)
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 8192:
            return password_page("입력 길이를 확인해 주세요.", 413)
    try:
        values = parse_qs(body.decode("utf-8"), max_num_fields=2)
        password = values.get("password", [""])[0]
    except (ValueError, UnicodeError):
        return password_page("입력 형식을 확인해 주세요.", 422)
    return await run_in_threadpool(authenticate, request, password)


@router.get("/robots.txt")
def robots():
    return PlainTextResponse("User-agent: *\nDisallow: /\n")


def install(app):
    app.include_router(router)

    @app.middleware("http")
    async def team_gate(request, call_next):
        path = request.url.path
        # tick은 외부 스케줄러가 쿠키 없이 부른다. 자체 비밀값(X-Tick-Secret)으로 지킨다 (D-031).
        if path not in {"/robots.txt", "/access", TICK_PATH} and not allowed(request):
            if path == "/api" or path.startswith("/api/"):
                response = JSONResponse(
                    {"error": {"code": "AUTH_REQUIRED", "message": "팀 접근 확인이 필요합니다."}},
                    status_code=401,
                )
            else:
                response = password_page()
        elif path == "/access" and request.method == "GET":
            response = password_page()
        else:
            response = await call_next(request)
        response.headers.update(SECURITY_HEADERS)
        return response
