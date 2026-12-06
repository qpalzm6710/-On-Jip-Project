"""회원가입·로그인·동의 기록 (D-050): 가입 → 동의 → 알림 선택 → 가구 등록."""

import secrets
from datetime import UTC, datetime, timedelta

import pytest
from app import accounts
from app.db.models import Account, ConsentRecord
from app.main import create_app
from app.settings import Settings
from fastapi.testclient import TestClient
from sqlalchemy import func, select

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


EMAIL = "resident@example.invalid"
AGE = {"age_over_14": True}  # D-066


def new_password():
    """작성 규칙(D-081)을 지키는 임의의 비밀번호."""
    while True:
        value = "Aa1-" + secrets.token_urlsafe(12)
        if not accounts.password_problems(value):
            return value


def credentials(login_id="hyunji_01"):
    return {"login_id": login_id, "password": new_password()}


def sign_up(client, body=None, email=EMAIL):
    """가입하고 로그인에 쓸 아이디·비밀번호를 돌려준다."""
    body = body or credentials()
    result = client.post("/api/v1/accounts", json={**body, "email": email, **AGE})
    assert result.status_code == 201, result.text
    return body


def agree(client, kind="privacy", agreed=True, version=None):
    version = version or client.get("/api/v1/consent-document").json()["version"]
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
    # D-069: 비용을 올려도 저장된 값에 적힌 옛 비용(p=1)으로 만든 해시는 그대로 검증된다.
    n, r, p = stored.split("$")[1:4]
    assert (int(n), int(r), int(p)) == (2**14, 8, 5)
    import hashlib

    salt = bytes(16)
    old = hashlib.scrypt(b"correct horse", salt=salt, n=2**14, r=8, p=1, dklen=32)
    assert accounts.verify_password("correct horse", f"scrypt$16384$8$1${salt.hex()}${old.hex()}")


def test_full_flow_signup_consent_household(harness):
    make, _ = harness
    client, app = make()
    body = sign_up(client)
    account = client.get("/api/v1/account").json()
    assert account == {
        "login_id": body["login_id"],
        "has_household": False,
        "email_masked": "re***@example.invalid",
        "tour_seen_at": None,
        "consents": [],
    }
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
        "/api/v1/accounts",
        json={"login_id": login_id, "password": new_password(), "email": EMAIL, **AGE},
    )
    assert result.status_code == 422


def test_short_password_and_duplicate_id(harness):
    make, _ = harness
    client, _ = make()
    assert (
        client.post(
            "/api/v1/accounts",
            json={"login_id": "hyunji_01", "password": "short", "email": EMAIL, **AGE},
        )
    ).status_code == 422
    body = sign_up(client)
    other, _ = make()
    again = other.post(
        "/api/v1/accounts",
        json={
            "login_id": body["login_id"].upper(),
            "password": new_password(),
            "email": EMAIL,
            **AGE,
        },
    )
    assert again.status_code == 409


@pytest.mark.parametrize(
    ("password", "message"),
    [
        ("abcdefgh", "영문과 숫자를 섞어 주세요."),
        ("tg7kqz", "8자 이상으로 해 주세요."),
        ("Tg7dddd9", "같은 글자를 4번 이상 이어 쓸 수 없어요."),
        ("Tg712345x", "12345, abcde처럼 이어진 글자는 쓸 수 없어요."),
        ("Tg7qwerty1", "qwert처럼 키보드 순서대로 쓴 글자는 쓸 수 없어요."),
        ("hyunji_01x9", "아이디가 들어가면 안 돼요."),
        ("Password1", "너무 흔한 비밀번호예요. 다른 것으로 정해 주세요."),
    ],
)
def test_sign_up_enforces_the_password_rules_on_the_server(harness, password, message):
    """D-081: 화면을 거치지 않고 API 를 직접 불러도 쉬운 비밀번호로는 가입할 수 없다."""
    make, _ = harness
    client, app = make()
    body = {"login_id": "hyunji_01", "password": password, "email": EMAIL, **AGE}
    result = client.post("/api/v1/accounts", json=body)
    assert result.status_code == 422
    assert result.json()["error"]["message"] == message
    with app.state.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(Account)) == 0


def test_login_does_not_apply_the_new_password_rules(harness):
    """규칙이 생기기 전에 만든 계정은 예전 비밀번호로 계속 들어올 수 있어야 한다."""
    make, now = harness
    client, app = make()
    old = "abcdefgh"
    assert accounts.password_problems(old)
    with app.state.session_factory() as db:
        db.add(
            Account(
                id="acc-old",
                mode="live",
                login_id="old_user",
                password_hash=accounts.hash_password(old),
                email=EMAIL,
                created_at=now[0],
            )
        )
        db.commit()
    assert (
        client.post("/api/v1/login", json={"login_id": "old_user", "password": old}).status_code
        == 200
    )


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


# ---------- D-059 이메일과 비밀번호 재설정 ----------


class Mailbox:
    def __init__(self):
        self.sent = []

    def __call__(self, *, to, subject, body):
        self.sent.append({"to": to, "subject": subject, "body": body})

    def token(self):
        """메일 본문에서 재설정 코드를 꺼낸다(빈 줄 사이의 한 줄)."""
        return self.sent[-1]["body"].split("\n\n")[1].strip()


def with_mail(make):
    client, app = make()
    app.state.mailer = Mailbox()
    return client, app


@pytest.mark.parametrize("email", ["", "no-at-sign", "two@@example.com", "a@b", "has space@x.com"])
def test_signup_requires_a_plausible_email(harness, email):
    make, _ = harness
    client, _ = make()
    result = client.post("/api/v1/accounts", json={**credentials(), "email": email, **AGE})
    assert result.status_code == 422


def test_signup_without_email_is_rejected(harness):
    make, _ = harness
    client, _ = make()
    assert client.post("/api/v1/accounts", json={**credentials(), **AGE}).status_code == 422


@pytest.mark.parametrize("age", [{}, {"age_over_14": False}])
def test_signup_requires_age_over_14_confirmation(harness, age):
    """D-066: "만 14세 이상입니다"를 확인하지 않으면 가입을 받지 않는다."""
    make, _ = harness
    client, app = make()
    result = client.post("/api/v1/accounts", json={**credentials(), "email": EMAIL, **age})
    assert result.status_code == 422 and "만 14세" in result.text
    with app.state.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(Account)) == 0  # 아무것도 저장하지 않는다


def test_signup_records_when_age_was_confirmed(harness):
    make, _ = harness
    client, app = make()
    sign_up(client)
    with app.state.session_factory() as db:
        assert db.scalars(select(Account)).one().age_confirmed_at is not None


def test_consent_document_states_age_and_optional_effects(harness):
    make, _ = harness
    client, _ = make()
    document = client.get("/api/v1/consent-document").json()
    assert "만 14세" in document["age_requirement"]
    effects = {e["item"]: e for e in document["optional_effects"]}
    # 서버 동작과 같아야 한다: 집 안 온도가 없으면 냉방·위험 판단을 하지 않는다(D-051).
    assert (
        "28℃" in effects["집 안 온도·습도"]["lose"] and "30℃" in effects["집 안 온도·습도"]["lose"]
    )
    assert {i["name"] for i in document["optional_items"]} >= set(effects)


def test_reset_flow_changes_the_password_and_ends_old_sessions(harness):
    make, _ = harness
    client, app = with_mail(make)
    body = sign_up(client)
    agree(client)
    client.post("/api/v1/households", json=HOUSEHOLD)
    other, _ = make()  # 다른 기기에서도 로그인해 둔다
    assert other.post("/api/v1/login", json=body).status_code == 200

    request = {"login_id": body["login_id"], "email": EMAIL.upper()}  # 대소문자는 가리지 않는다
    assert client.post("/api/v1/password-reset", json=request).status_code == 204
    (mail,) = app.state.mailer.sent
    assert mail["to"] == EMAIL and body["password"] not in mail["body"]
    token = app.state.mailer.token()
    with app.state.session_factory() as db:
        from app.db.models import PasswordReset

        stored = db.scalar(select(PasswordReset))
        assert token not in stored.token_hash  # 코드 원문은 저장하지 않는다

    fresh = new_password()
    confirm = {"token": token, "new_password": fresh}
    assert client.post("/api/v1/password-reset/confirm", json=confirm).status_code == 204
    assert client.post("/api/v1/password-reset/confirm", json=confirm).status_code == 400  # 한 번만
    # 기존 로그인은 모두 끊긴다(가구 세션과 계정 쿠키 둘 다).
    assert other.get("/api/v1/households/current").status_code == 401
    assert other.get("/api/v1/account").status_code == 401
    assert client.post("/api/v1/login", json=body).status_code == 401  # 옛 비밀번호
    relogin = client.post("/api/v1/login", json={**body, "password": fresh})
    assert relogin.status_code == 200 and relogin.json()["has_household"] is True


def test_reset_request_never_reveals_whether_the_account_exists(harness):
    make, _ = harness
    client, app = with_mail(make)
    body = sign_up(client)
    for request in (
        {"login_id": "nobody_1", "email": EMAIL},
        {"login_id": body["login_id"], "email": "other@example.invalid"},
        {"login_id": "bad id", "email": "not-an-email"},
    ):
        assert client.post("/api/v1/password-reset", json=request).status_code == 204
    assert app.state.mailer.sent == []


def test_reset_code_expires(harness):
    make, now = harness
    client, app = with_mail(make)
    body = sign_up(client)
    client.post("/api/v1/password-reset", json={"login_id": body["login_id"], "email": EMAIL})
    now[0] += timedelta(minutes=accounts.RESET_TTL_MIN + 1)
    result = client.post(
        "/api/v1/password-reset/confirm",
        json={"token": app.state.mailer.token(), "new_password": new_password()},
    )
    assert result.status_code == 400
    assert client.post("/api/v1/login", json=body).status_code == 200  # 비밀번호는 그대로다


def test_reset_rejects_wrong_code_and_short_password(harness):
    make, _ = harness
    client, app = with_mail(make)
    body = sign_up(client)
    client.post("/api/v1/password-reset", json={"login_id": body["login_id"], "email": EMAIL})
    wrong = {"token": secrets.token_urlsafe(32), "new_password": new_password()}
    assert client.post("/api/v1/password-reset/confirm", json=wrong).status_code == 400
    token = app.state.mailer.token()
    short = {"token": token, "new_password": "short"}
    assert client.post("/api/v1/password-reset/confirm", json=short).status_code == 422
    # D-081: 가입과 같은 작성 규칙. 아이디가 들어간 비밀번호도 받지 않는다.
    for weak in ("abcdefgh", "Tg712345x", body["login_id"] + "7x"):
        refused = client.post(
            "/api/v1/password-reset/confirm", json={"token": token, "new_password": weak}
        )
        assert refused.status_code == 422, weak
    assert client.post("/api/v1/login", json=body).status_code == 200  # 비밀번호는 바뀌지 않았다
    # 규칙에 걸린 요청은 코드를 쓰지 않는다. 같은 코드로 다시 정할 수 있다.
    fresh = new_password()
    again = client.post(
        "/api/v1/password-reset/confirm", json={"token": token, "new_password": fresh}
    )
    assert again.status_code == 204
    # 코드가 틀리면 비밀번호가 약해도 규칙 안내 대신 코드 오류만 알린다.
    wrong_weak = {"token": secrets.token_urlsafe(32), "new_password": "short"}
    assert client.post("/api/v1/password-reset/confirm", json=wrong_weak).status_code == 400


def test_reset_requests_are_throttled(harness):
    make, _ = harness
    client, app = with_mail(make)
    body = sign_up(client)
    request = {"login_id": body["login_id"], "email": EMAIL}
    for _ in range(app.state.settings.login_max_failures):
        assert client.post("/api/v1/password-reset", json=request).status_code == 204
    assert client.post("/api/v1/password-reset", json=request).status_code == 429


def test_without_a_mail_service_no_code_is_created(harness):
    make, _ = harness
    client, app = make()  # 메일 서비스가 연결되지 않은 기본 상태
    body = sign_up(client)
    request = {"login_id": body["login_id"], "email": EMAIL}
    assert client.post("/api/v1/password-reset", json=request).status_code == 204
    with app.state.session_factory() as db:
        from app.db.models import PasswordReset

        assert db.scalars(select(PasswordReset)).all() == []


def test_email_can_be_changed_with_the_current_password(harness):
    make, _ = harness
    client, _ = make()
    body = sign_up(client)
    change = {"email": "new.address@example.invalid", "password": body["password"]}
    result = client.put("/api/v1/account/email", json=change)
    assert result.status_code == 200 and result.json()["email_masked"] == "ne***@example.invalid"
    assert (
        client.put("/api/v1/account/email", json={**change, "password": "x" * 12}).status_code
        == 401
    )
    assert client.put("/api/v1/account/email", json={**change, "email": "nope"}).status_code == 422


# ---------- D-060 동의 문서, 탈퇴, 위치 없이 건물 찾기 ----------


def test_consent_document_states_the_four_required_notices(harness):
    make, _ = harness
    client, app = make()
    document = client.get("/api/v1/consent-document")  # 로그인 전에도 볼 수 있다
    assert document.status_code == 200
    body = document.json()
    assert body["version"] == app.state.consent_document.version
    assert body["purposes"] and body["required_items"] and body["retention"] and body["refusal"]
    names = " ".join(item["name"] for item in body["required_items"])
    assert "이메일" in names and "아이디" in names  # 서버가 실제로 받는 항목이 빠지지 않는다
    # 정해지지 않은 값은 지어내지 않는다.
    assert body["status"] == "draft"
    assert body["controller"] is None and body["privacy_officer"] is None
    assert body["location_use"]["stored"] is False


def test_privacy_consent_must_be_for_the_current_document(harness):
    make, now = harness
    client, _ = make()
    sign_up(client)
    stale = {"kind": "privacy", "version": "draft-0", "agreed": True}
    assert client.post("/api/v1/consents", json=stale).status_code == 409
    assert client.post("/api/v1/households", json=HOUSEHOLD).status_code == 403
    # 철회와 알림 선택은 문서 버전과 상관없이 기록한다.
    assert client.post("/api/v1/consents", json={**stale, "agreed": False}).status_code == 201
    assert client.post("/api/v1/consents", json={**stale, "kind": "notify"}).status_code == 201
    now[0] += timedelta(minutes=1)  # 철회 뒤에 다시 동의한다
    agree(client)
    assert client.post("/api/v1/households", json=HOUSEHOLD).status_code == 201


def test_deleting_the_account_erases_everything_of_that_household_only(harness):
    from app.db import models

    make, _ = harness
    client, app = make()
    body = sign_up(client)
    agree(client)
    agree(client, kind="notify")
    client.post("/api/v1/households", json=HOUSEHOLD)
    assert (
        client.post("/api/v1/indoor-observations", json={"temperature_c": 27.0}).status_code == 201
    )
    recommendation = client.get("/api/v1/home").json()["recommendation"]["recommendation_id"]
    feedback = {
        "feeling": "hot",
        "recommendation_id": recommendation,
        "idempotency_key": f"{recommendation}:comfort:hot",
    }
    assert client.post("/api/v1/comfort-feedback", json=feedback).status_code == 201
    client.patch("/api/v1/preferences", json={"vent_start_c": 25.5})

    neighbour, _ = make()  # 지우면 안 되는 다른 가구
    sign_up(neighbour, credentials("neighbour_1"))
    agree(neighbour)
    neighbour.post("/api/v1/households", json=HOUSEHOLD)
    neighbour.post("/api/v1/indoor-observations", json={"temperature_c": 26.0})
    neighbour.get("/api/v1/home")

    wrong = client.post("/api/v1/account/delete", json={"password": "x" * 12})
    assert wrong.status_code == 401
    assert (
        client.post("/api/v1/account/delete", json={"password": body["password"]}).status_code
        == 204
    )
    assert client.get("/api/v1/account").status_code == 401
    assert client.get("/api/v1/households/current").status_code == 401
    assert client.post("/api/v1/login", json=body).status_code == 401  # 계정이 없다
    with app.state.session_factory() as db:
        counts = {
            model.__tablename__: len(db.scalars(select(model)).all())
            for model in (
                models.Account,
                models.Household,
                models.ConsentRecord,
                models.IndoorObservation,
                models.RecommendationRow,
                models.EnvironmentSnapshotRow,
                models.ComfortFeedback,
                models.PreferenceEvent,
            )
        }
    # 남은 것은 이웃 가구의 것뿐이다.
    assert counts == {
        "accounts": 1,
        "households": 1,
        "consent_records": 1,
        "indoor_observations": 1,
        "recommendations": 1,
        "environment_snapshots": 1,
        "comfort_feedback": 0,
        "preference_events": 0,
    }
    assert neighbour.get("/api/v1/households/current").status_code == 200
    # 같은 아이디로 다시 가입할 수 있다.
    again = client.post("/api/v1/accounts", json={**body, "email": EMAIL, **AGE})
    assert again.status_code == 201


def test_account_without_a_household_can_be_deleted(harness):
    make, _ = harness
    client, _ = make()
    body = sign_up(client)
    assert (
        client.post("/api/v1/account/delete", json={"password": body["password"]}).status_code
        == 204
    )
    assert client.post("/api/v1/login", json=body).status_code == 401


def test_meta_reports_whether_reset_mail_can_be_sent(harness):
    # D-069: 메일 발송 수단이 없으면 화면이 '메일을 보냈어요'라고 하지 않게 서버가 알려 준다.
    make, _ = harness
    client, app = make()
    assert client.get("/api/v1/meta").json()["password_reset_available"] is False
    app.state.mailer = lambda to, subject, body: None
    assert client.get("/api/v1/meta").json()["password_reset_available"] is True


def test_new_consent_version_needs_a_new_agreement_before_registering(harness):
    # D-072: 동의서 version 을 올리면 옛 동의로는 가구를 새로 등록할 수 없고, meta 로 화면에 알린다.
    make, now = harness
    client, app = make()
    sign_up(client)
    agree(client)
    old = app.state.consent_document.version
    assert client.get("/api/v1/meta").json()["consent_version"] == old
    doc = app.state.consent_document
    app.state.consent_document = doc.model_copy(update={"version": "draft-9"})
    assert client.get("/api/v1/meta").json()["consent_version"] == "draft-9"
    assert client.post("/api/v1/households", json=HOUSEHOLD).status_code == 403
    now[0] += timedelta(minutes=1)
    agree(client)
    assert client.post("/api/v1/households", json=HOUSEHOLD).status_code == 201


# ---------- D-088: 가이드(투어) 노출 기록을 계정에, 로그인 유지 ----------


def test_tour_seen_is_kept_on_the_account_across_devices(harness):
    make, now = harness
    first, _ = make()
    body = sign_up(first)
    assert first.get("/api/v1/account").json()["tour_seen_at"] is None
    seen = first.patch("/api/v1/account", json={"tour_seen": True})
    assert seen.status_code == 200, seen.text
    stamp = seen.json()["tour_seen_at"]
    assert stamp.startswith("2026-11-24T04:00")

    # 다른 기기에서 로그인해도 본 것으로 나온다
    second, _ = make()
    assert second.post("/api/v1/login", json=body).json()["tour_seen_at"] == stamp
    # 다시 보내도 처음 시각을 지킨다(되돌리지 않는다)
    now[0] += timedelta(days=3)
    assert second.patch("/api/v1/account", json={"tour_seen": True}).json()["tour_seen_at"] == stamp


@pytest.mark.parametrize("body", [{"tour_seen": False}, {}, {"tour_seen": True, "login_id": "x"}])
def test_tour_seen_cannot_be_undone_or_carry_other_fields(harness, body):
    make, _ = harness
    client, _ = make()
    sign_up(client)
    assert client.patch("/api/v1/account", json=body).status_code == 422
    assert client.get("/api/v1/account").json()["tour_seen_at"] is None


def test_tour_seen_needs_login(harness):
    make, _ = harness
    client, _ = make()
    assert client.patch("/api/v1/account", json={"tour_seen": True}).status_code == 401


def cookie_lines(response):
    """Set-Cookie 줄을 쿠키 이름별로."""
    return {line.split("=", 1)[0]: line for line in response.headers.get_list("set-cookie")}


def test_login_keeps_the_session_for_30_days_by_default(harness):
    make, _ = harness
    first, _ = make()
    body = sign_up(first)
    agree(first)
    first.post("/api/v1/households", json=HOUSEHOLD)

    for payload in (body, {**body, "remember": True}):
        client, _ = make()
        lines = cookie_lines(client.post("/api/v1/login", json=payload))
        assert "Max-Age=2592000" in lines["onjip_account"]
        assert "Max-Age=2592000" in lines["onjip_session"]


def test_login_without_remember_sets_session_cookies(harness):
    make, _ = harness
    first, _ = make()
    body = sign_up(first)
    agree(first)
    household_id = first.post("/api/v1/households", json=HOUSEHOLD).json()["id"]

    client, _ = make()
    result = client.post("/api/v1/login", json={**body, "remember": False})
    assert result.status_code == 200
    lines = cookie_lines(result)
    for name in ("onjip_account", "onjip_session"):
        # 세션 쿠키: 만료 시각이 없어 브라우저를 닫으면 사라진다
        assert "max-age" not in lines[name].lower() and "expires" not in lines[name].lower()
        assert "HttpOnly" in lines[name]
    # 쿠키가 살아 있는 동안에는 그대로 쓸 수 있다
    assert client.get("/api/v1/account").status_code == 200
    assert client.get("/api/v1/households/current").json()["id"] == household_id


def test_household_registered_after_a_session_only_login_is_session_only_too(harness):
    make, _ = harness
    first, _ = make()
    body = sign_up(first)
    first.post("/api/v1/logout")

    client, _ = make()
    client.post("/api/v1/login", json={**body, "remember": False})
    agree(client)
    created = client.post("/api/v1/households", json=HOUSEHOLD)
    assert created.status_code == 201, created.text
    assert "max-age" not in cookie_lines(created)["onjip_session"].lower()

    # 유지로 들어온 기기에서는 가구 세션도 30일이다
    kept, _ = make()
    lines = cookie_lines(kept.post("/api/v1/login", json=body))
    assert "Max-Age=2592000" in lines["onjip_session"]


def test_migration_0020_matches_models_and_reverses(tmp_path, monkeypatch):
    from alembic import command
    from alembic.config import Config
    from app.db.models import Base
    from sqlalchemy import create_engine, inspect

    url = f"sqlite:///{tmp_path / 'migrate.sqlite'}"
    monkeypatch.setenv("APP_MODE", "live")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SESSION_SECRET", "x" * 40)
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url)
    engine = create_engine(url)

    def columns(table):
        return {c["name"]: c["nullable"] for c in inspect(engine).get_columns(table)}

    def model(table):
        return {c.name: c.nullable for c in Base.metadata.tables[table].columns}

    added = {"accounts": {"tour_seen_at"}, "households": {"bill_so_far_won", "bill_so_far_on"}}
    command.upgrade(config, "0019")
    for table, names in added.items():
        assert not names & set(columns(table)), table
    command.upgrade(config, "head")
    for table, names in added.items():
        assert columns(table) == model(table) and names <= set(columns(table)), table
    command.downgrade(config, "0019")
    for table, names in added.items():
        assert not names & set(columns(table)), table
    engine.dispose()
