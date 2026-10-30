"""Deployment gate checks use only generated secrets and a temporary local database."""

import logging
import secrets

import pytest
from app.main import create_app, install_log_redaction, redact
from app.routers.access import SECURITY_HEADERS
from app.settings import Settings
from fastapi.testclient import TestClient
from itsdangerous import TimestampSigner


@pytest.fixture
def deployment(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>SPA test</html>", encoding="utf-8")
    (dist / "app.js").write_text("export {};", encoding="utf-8")
    settings = Settings(
        _env_file=None,
        APP_MODE="demo",
        DATABASE_URL=f"sqlite:///{tmp_path / 'app.db'}",
        SESSION_SECRET=secrets.token_urlsafe(32),
        LIVE_ACCESS_PASSWORD=secrets.token_urlsafe(32),
        WEB_DIST_PATH=dist,
        COOKIE_SECURE=False,
    )
    return settings


def test_gate_covers_screens_assets_and_api(deployment):
    with TestClient(create_app(deployment)) as client:
        for path in ("/start", "/home", "/admin", "/app.js", "/docs", "/openapi.json"):
            response = client.get(path)
            assert response.status_code == 200
            assert "팀 접근 비밀번호" in response.text
            assert "SPA test" not in response.text
        response = client.get("/api/v1/meta")
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "AUTH_REQUIRED"


def test_password_cookie_and_tampering(deployment):
    with TestClient(create_app(deployment)) as client:
        assert (
            client.post("/access", data={"password": secrets.token_urlsafe(24)}).status_code == 401
        )
        response = client.post(
            "/access",
            data={"password": deployment.live_access_password.get_secret_value()},
            follow_redirects=False,
        )
        assert response.status_code == 303
        assert "HttpOnly" in response.headers["set-cookie"]
        assert "SameSite=lax" in response.headers["set-cookie"]
        assert client.get("/api/v1/meta").status_code == 200
        assert "SPA test" in client.get("/home").text
        assert client.get("/app.js").text == "export {};"
        client.cookies.clear()
        client.cookies.set("onjip_access", secrets.token_urlsafe(32))
        assert client.get("/api/v1/meta").status_code == 401


def test_gate_lock_persists_across_instances(deployment, tmp_path):
    settings = deployment.model_copy(update={"database_url": f"sqlite:///{tmp_path / 'gate.db'}"})
    with TestClient(create_app(settings)) as client:
        for _ in range(settings.login_max_failures):
            assert (
                client.post("/access", data={"password": secrets.token_urlsafe(16)}).status_code
                == 401
            )
        cookies = dict(client.cookies)
    with TestClient(create_app(settings)) as client:
        client.cookies.update(cookies)
        assert (
            client.post(
                "/access", data={"password": settings.live_access_password.get_secret_value()}
            ).status_code
            == 429
        )


def test_cookie_expiration_and_password_rotation(deployment, monkeypatch):
    with TestClient(create_app(deployment)) as client:
        client.post(
            "/access", data={"password": deployment.live_access_password.get_secret_value()}
        )
        timestamp = TimestampSigner.get_timestamp
        monkeypatch.setattr(
            TimestampSigner,
            "get_timestamp",
            lambda self: timestamp(self) + deployment.access_session_ttl_s + 1,
        )
        assert client.get("/api/v1/meta").status_code == 401
        monkeypatch.undo()
        client.app.state.settings = deployment.model_copy(
            update={
                "live_access_password": Settings(
                    _env_file=None, APP_MODE="demo", LIVE_ACCESS_PASSWORD=secrets.token_urlsafe(32)
                ).live_access_password
            }
        )
        assert client.get("/api/v1/meta").status_code == 401


@pytest.mark.parametrize("enabled", [True, False])
def test_headers_and_robots(deployment, enabled):
    if not enabled:
        deployment = deployment.model_copy(update={"live_access_password": None})
    with TestClient(create_app(deployment)) as client:
        for path in ("/robots.txt", "/start", "/api/v1/meta", "/api/nonexistent"):
            response = client.get(path)
            for name, value in SECURITY_HEADERS.items():
                assert response.headers[name] == value
        assert client.get("/robots.txt").text == "User-agent: *\nDisallow: /\n"


def test_demo_without_keys_or_gate_and_static_switch(deployment):
    deployment = deployment.model_copy(update={"live_access_password": None})
    assert deployment.kma_service_key is None
    assert deployment.airkorea_service_key is None
    with TestClient(create_app(deployment)) as client:
        assert client.get("/api/v1/meta").status_code == 200
        assert "SPA test" in client.get("/start").text
    with TestClient(create_app(deployment.model_copy(update={"serve_static": False}))) as client:
        assert client.get("/start").status_code == 404
        assert client.get("/api/v1/meta").status_code == 200


def test_production_cookie_default():
    settings = Settings(_env_file=None, APP_MODE="demo", APP_ENV="production")
    assert settings.cookie_secure is True
    assert Settings(_env_file=None, APP_MODE="demo").cookie_secure is False
    assert (
        Settings(
            _env_file=None, APP_MODE="demo", APP_ENV="production", COOKIE_SECURE=False
        ).cookie_secure
        is False
    )


def test_live_gate_and_secure_cookie(deployment):
    from app.domain.enums import Mode

    settings = deployment.model_copy(update={"app_mode": Mode.LIVE, "cookie_secure": True})
    with TestClient(create_app(settings), base_url="https://testserver") as client:
        assert client.get("/api/v1/meta").status_code == 401
        response = client.post(
            "/access",
            data={"password": settings.live_access_password.get_secret_value()},
            follow_redirects=False,
        )
        assert response.status_code == 303
        assert all("Secure" in cookie for cookie in response.headers.get_list("set-cookie"))
        assert client.get("/api/v1/meta").status_code == 200


def test_cross_origin_and_oversize_form_rejected(deployment):
    with TestClient(create_app(deployment)) as client:
        assert (
            client.post(
                "/access",
                data={"password": secrets.token_urlsafe(16)},
                headers={"origin": "https://untrusted.invalid"},
            ).status_code
            == 403
        )
        assert client.post("/access", data={"password": "x" * 9000}).status_code == 413


@pytest.mark.parametrize("driver", ["postgresql+psycopg", "postgresql", "postgres"])
def test_database_connection_information_is_redacted(deployment, caplog, driver):
    from sqlalchemy.engine import URL

    parts = [secrets.token_hex(12) for _ in range(4)]
    connection = URL.create(
        driver,
        username=parts[0],
        password=parts[1],
        host=parts[2],
        database=parts[3],
    ).render_as_string(hide_password=False)
    settings = deployment.model_copy(update={"database_url": connection})
    install_log_redaction(settings)
    with caplog.at_level(logging.ERROR):
        logging.getLogger("onjip.test").error(
            "Connection failed: %s %s", connection, " ".join(parts)
        )
    assert all(value not in caplog.text for value in parts)
    assert redact(connection) == "[REDACTED]"
