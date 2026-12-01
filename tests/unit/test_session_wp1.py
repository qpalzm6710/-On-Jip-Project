"""Unit checks for signed sessions and secret-safe logs."""

import logging
import secrets
from types import SimpleNamespace

import pytest
from app.main import install_log_redaction, redact
from app.routers.deps import require_admin, signer
from fastapi import HTTPException
from pydantic import SecretStr


def test_cookie_purpose_separation():
    from itsdangerous import BadSignature

    request = SimpleNamespace(
        app=SimpleNamespace(
            state=SimpleNamespace(
                settings=SimpleNamespace(session_secret=SecretStr(secrets.token_urlsafe(32)))
            )
        )
    )
    token = signer(request, "household").dumps("session-id")
    assert signer(request, "household").loads(token) == "session-id"
    with pytest.raises(BadSignature):
        signer(request, "admin").loads(token)


def test_admin_unconfigured_rejected():
    request = SimpleNamespace(
        app=SimpleNamespace(
            state=SimpleNamespace(settings=SimpleNamespace(admin_demo_password=None))
        )
    )
    with pytest.raises(HTTPException) as caught:
        require_admin(request)
    assert caught.value.status_code == 401


def test_query_masking_for_unconfigured_keys():
    value = secrets.token_urlsafe(32)
    masked = redact(f"GET /?serviceKey={value}&page=1")
    assert value not in masked
    assert "page=1" in masked
    assert value not in redact(f"serviceKey%3D{value}%26page%3D1")


def test_log_installation_is_idempotent():
    settings = SimpleNamespace(
        kma_service_key=None, airkorea_service_key=None, ggclimate_api_key=None
    )
    install_log_redaction(settings)
    factory = logging.getLogRecordFactory()
    install_log_redaction(settings)
    assert logging.getLogRecordFactory() is factory


def test_uvicorn_access_log_keeps_its_arguments_but_redacts_them():
    # uvicorn 의 접속 기록 형식기는 인자 5개를 꺼내 쓴다. 비우면 요청마다 로그 오류가 난다.
    from uvicorn.logging import AccessFormatter

    settings = SimpleNamespace(
        kma_service_key=None, airkorea_service_key=None, ggclimate_api_key=None
    )
    install_log_redaction(settings)
    secret = "abcDEF1234567890secret"
    record = logging.getLogger("uvicorn.access").makeRecord(
        "uvicorn.access", logging.INFO, __file__, 1, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", f"/x?serviceKey={secret}", "1.1", 200), None,
    )
    text = AccessFormatter(use_colors=False).format(record)
    assert '"GET /x?serviceKey=[REDACTED] HTTP/1.1" 200' in text
    assert secret not in text
