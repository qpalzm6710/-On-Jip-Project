"""회원가입·로그인·동의 기록 (D-050): 가입 → 동의 → 알림 선택 → 가구 등록."""

import secrets
from datetime import UTC, datetime, timedelta

import pytest
from app import accounts
from app.db.models import Account, ConsentRecord
from app.main import create_app
from app.settings import Settings
from fastapi.testclient import TestClient
from sqlalchemy import select

DONG = "4111574000"
HOUSEHOLD = {
    "dong_code": DONG,
    "has_cooling": "yes",
    "heating_type": "individual_gas",
    "housing_type": "apartment",
}


@pytest.fixture
def harness(tmp_path, monkeypatch):
    for name in ("KMA_SERVICE_KEY", "AIRKOREA_SERVICE_KEY", "GGCLIMATE_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    registry = tmp_path / "regions.csv"
    registry.write_text(
        "dong_code,sido,sigungu,eupmyeondong,nx,ny,lon,lat\n"
        f"{DONG},경기도,수원시팔달구,행궁동,61,121,127.0147,37.2812\n",
        encoding="utf-8",
    )
    now = [datetime(2026, 11, 24, 4, 0, tzinfo=UTC)]
    secret = secrets.token_urlsafe(32)
    apps = []

    def make(mode="live"):
        settings = Settings(
            _env_file=None,
            APP_MODE=mode,
            SESSION_SECRET=secret,
            DATABASE_URL=f"sqlite:///{tmp_path / 'db.sqlite'}",
            REGION_CSV_PATH=registry,
            WEB_DIST_PATH=tmp_path / "dist",
        )
        app = create_app(settings, deps_overrides={"clock": lambda: now[0]})
        apps.append(app)
        return TestClient(app), app

    yield make, now
    for app in apps:
        app.state.engine.dispose()


def credentials(login_id="hyunji_01"):
    return {"login_id": login_id, "password": secrets.token_urlsafe(12)}


def sign_up(client, body=None):
    body = body or credentials()
    result = client.post("/api/v1/accounts", json=body)
    assert result.status_code == 201, result.text
    return body


def agree(client, kind="privacy", agreed=True, version="v1"):
    result = client.post(
        "/api/v1/consents", json={"kind": kind, "version": version, "agreed": agreed}
    )
    assert result.status_code == 201, result.text
    return result.json()


def test_password_hash_roundtrip_and_format():
    stored = accounts.hash_password("correct horse")
    assert stored.startswith("scrypt$") and "correct horse" not in stored
    assert accounts.verify_password("correct horse", stored)
    assert not accounts.verify_password("wrong horse", stored)
    assert not accounts.verify_password("correct horse", "not-a-hash")


def test_full_flow_signup_consent_household(harness):
    make, _ = harness
    client, app = make()
    body = sign_up(client)
    account = client.get("/api/v1/account").json()
    assert account == {"login_id": body["login_id"], "has_household": False, "consents": []}
    assert client.get("/api/v1/households/current").status_code == 401

    # 동의 전에는 가구를 등록할 수 없다
    assert client.post("/api/v1/households", json=HOUSEHOLD).status_code == 403
    consent = agree(client)
    assert consent["agreed"] is True and consent["created_at"].startswith("2026-11-24")
    agree(client, kind="notify", agreed=False)

    created = client.post("/api/v1/households", json=HOUSEHOLD)
    assert created.status_code == 201, created.text
    assert client.get("/api/v1/households/current").json()["id"] == created.json()["id"]
    account = client.get("/api/v1/account").json()
    assert account["has_household"] is True
    assert {c["kind"]: c["agreed"] for c in account["consents"]} == {
        "notify": False,
        "privacy": True,
    }
    # 한 계정 = 한 가구
    assert client.post("/api/v1/households", json=HOUSEHOLD).status_code == 409
    with app.state.session_factory() as db:
        row = db.scalar(select(Account))
        assert row.password_hash.startswith("scrypt$") and body["password"] not in row.password_hash


def test_login_on_another_device_restores_household(harness):
    make, _ = harness
    first, _ = make()
    body = sign_up(first)
    agree(first)
    household_id = first.post("/api/v1/households", json=HOUSEHOLD).json()["id"]

    second, _ = make()
    assert second.get("/api/v1/households/current").status_code == 401
    result = second.post("/api/v1/login", json=body)
    assert result.status_code == 200 and result.json()["has_household"] is True
    assert second.get("/api/v1/households/current").json()["id"] == household_id


def test_logout_ends_session(harness):
    make, _ = harness
    client, _ = make()
    sign_up(client)
    agree(client)
    client.post("/api/v1/households", json=HOUSEHOLD)
    assert client.post("/api/v1/logout").status_code == 204
    assert client.get("/api/v1/account").status_code == 401
    assert client.get("/api/v1/households/current").status_code == 401


def test_wrong_password_and_unknown_id_look_the_same(harness):
    make, _ = harness
    client, _ = make()
    body = sign_up(client)
    client.post("/api/v1/logout")
    wrong = client.post("/api/v1/login", json={**body, "password": "x" * 12})
    unknown = client.post("/api/v1/login", json={"login_id": "nobody_1", "password": "x" * 12})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_repeated_wrong_passwords_lock_the_device(harness):
    make, now = harness
    client, app = make()
    body = sign_up(client)
    client.post("/api/v1/logout")
    for _ in range(app.state.settings.login_max_failures):
        assert client.post("/api/v1/login", json={**body, "password": "x" * 12}).status_code == 401
    assert client.post("/api/v1/login", json=body).status_code == 429
    now[0] += timedelta(seconds=app.state.settings.login_lock_s + 1)
    assert client.post("/api/v1/login", json=body).status_code == 200


@pytest.mark.parametrize("login_id", ["abc", "한글아이디", "has space", "a" * 21, "bad-dash"])
def test_invalid_login_id_is_rejected(harness, login_id):
    make, _ = harness
    client, _ = make()
    result = client.post(
        "/api/v1/accounts", json={"login_id": login_id, "password": secrets.token_urlsafe(12)}
    )
    assert result.status_code == 422


def test_short_password_and_duplicate_id(harness):
    make, _ = harness
    client, _ = make()
    assert (
        client.post("/api/v1/accounts", json={"login_id": "hyunji_01", "password": "short"})
    ).status_code == 422
    body = sign_up(client)
    other, _ = make()
    again = other.post(
        "/api/v1/accounts",
        json={"login_id": body["login_id"].upper(), "password": secrets.token_urlsafe(12)},
    )
    assert again.status_code == 409


def test_consent_withdrawal_is_appended_not_overwritten(harness):
    make, now = harness
    client, app = make()
    sign_up(client)
    agree(client, kind="notify", agreed=True)
    now[0] += timedelta(days=1)
    withdrawn = agree(client, kind="notify", agreed=False)
    assert withdrawn["agreed"] is False and withdrawn["created_at"].startswith("2026-11-25")
    latest = client.get("/api/v1/account").json()["consents"]
    assert latest == [withdrawn]
    with app.state.session_factory() as db:
        assert len(db.scalars(select(ConsentRecord)).all()) == 2


def test_consent_requires_login_and_known_kind(harness):
    make, _ = harness
    client, _ = make()
    body = {"kind": "privacy", "version": "v1", "agreed": True}
    assert client.post("/api/v1/consents", json=body).status_code == 401
    sign_up(client)
    assert client.post("/api/v1/consents", json={**body, "kind": "marketing"}).status_code == 422


def test_accounts_are_separate_per_mode(harness):
    make, _ = harness
    live, _ = make("live")
    body = sign_up(live)
    demo, _ = make("demo")
    assert demo.post("/api/v1/login", json=body).status_code == 401


def test_participation_code_flow_still_works(harness):
    from conftest import enter_code

    make, _ = harness
    client, _ = make()
    enter_code(client)
    assert client.post("/api/v1/households", json=HOUSEHOLD).status_code == 201
    assert client.get("/api/v1/households/current").status_code == 200
