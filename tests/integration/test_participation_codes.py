"""Participation code sign-in: live requires a code; one code = one household."""

import secrets
from datetime import UTC, datetime, timedelta

import pytest
from app import participation
from app.db.models import Household, ParticipationCode
from app.db.models import Session as SessionRow
from app.main import create_app
from app.settings import Settings
from fastapi.testclient import TestClient
from sqlalchemy import select

DONG = "4111574000"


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
    now = [datetime(2026, 10, 26, 4, 0, tzinfo=UTC)]
    password = secrets.token_urlsafe(24)
    secret = secrets.token_urlsafe(32)
    apps = []

    def make(mode="live"):
        settings = Settings(
            _env_file=None,
            APP_MODE=mode,
            SESSION_SECRET=secret,
            ADMIN_DEMO_PASSWORD=password,
            DATABASE_URL=f"sqlite:///{tmp_path / 'db.sqlite'}",
            REGION_CSV_PATH=registry,
            WEB_DIST_PATH=tmp_path / "dist",
        )
        app = create_app(settings, deps_overrides={"clock": lambda: now[0]})
        apps.append(app)
        return TestClient(app), app

    yield make, now, password
    for app in apps:
        app.state.engine.dispose()


def admin(client, password):
    assert client.post("/api/v1/admin/session", json={"password": password}).status_code == 204


def issue(client, **body):
    result = client.post("/api/v1/admin/codes", json=body)
    assert result.status_code == 201, result.text
    assert result.headers["cache-control"] == "no-store"
    return result.json()


def enter(client, code):
    return client.post("/api/v1/session", json={"code": code})


def test_live_requires_a_code_to_register(harness):
    make, _, _ = harness
    client, _ = make()
    result = client.post("/api/v1/households", json={"dong_code": DONG})
    assert result.status_code == 401
    assert result.json()["error"]["code"] == "AUTH_REQUIRED"


def test_code_alphabet_has_no_look_alikes(harness):
    make, _, password = harness
    client, _ = make()
    admin(client, password)
    codes = {issue(client)["code"] for _ in range(30)}
    assert all(len(c) == 6 and set(c) <= set(participation.ALPHABET) for c in codes)
    assert not set("".join(codes)) & set("0O1IL")


def test_first_visit_setup_then_return_on_another_device(harness):
    make, _, password = harness
    staff, _ = make()
    admin(staff, password)
    issued = issue(staff)
    assert [r["status"] for r in staff.get("/api/v1/admin/codes").json()["items"]] == ["unused"]

    phone, app = make()
    result = enter(phone, issued["code"])
    assert result.status_code == 204 and result.content == b""  # nothing beyond "correct"
    assert phone.get("/api/v1/households/current").status_code == 401  # → setup steps
    created = phone.post("/api/v1/households", json={"dong_code": DONG})
    assert created.status_code == 201
    assert phone.get("/api/v1/households/current").json()["id"] == created.json()["id"]

    rows = staff.get("/api/v1/admin/codes").json()["items"]
    assert [(r["household"], r["status"], r["dong_label"]) for r in rows] == [
        ("H-01", "active", "행궁동")
    ]

    tablet, _ = make()  # same code later: straight to the same household, records continue
    lower = issued["code"].lower()
    assert enter(tablet, f" {lower[:3]}-{lower[3:]} ").status_code == 204
    assert tablet.get("/api/v1/households/current").json()["id"] == created.json()["id"]
    assert tablet.post("/api/v1/households", json={}).status_code == 401  # no second household
    with app.state.session_factory() as db:
        assert db.query(Household).count() == 1


def test_wrong_codes_lock_the_client_for_five_minutes(harness):
    make, now, password = harness
    staff, _ = make()
    admin(staff, password)
    code = issue(staff)["code"]
    client, _ = make()
    for _ in range(5):
        result = enter(client, "ZZZZZZ" if code != "ZZZZZZ" else "YYYYYY")
        assert result.status_code == 401
        assert result.json()["error"]["message"].startswith("코드를 찾지 못했어요")
    locked = enter(client, code)
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "RATE_LIMITED"
    # the lock is in the DB: a restarted (or another serverless) instance keeps it
    restarted = TestClient(make()[1], cookies=dict(client.cookies))
    assert enter(restarted, code).status_code == 429
    now[0] += timedelta(minutes=4, seconds=59)
    assert enter(client, code).status_code == 429
    now[0] += timedelta(seconds=2)
    assert enter(client, code).status_code == 204


def test_correct_code_resets_the_failure_count(harness):
    make, _, password = harness
    staff, _ = make()
    admin(staff, password)
    code = issue(staff)["code"]
    client, _ = make()
    for _ in range(4):
        enter(client, "ZZZZZZ")
    assert enter(client, code).status_code == 204
    for _ in range(4):
        assert enter(client, "ZZZZZZ").status_code == 401


def test_reissue_blocks_old_code_and_keeps_household(harness):
    make, _, password = harness
    staff, _ = make()
    admin(staff, password)
    old = issue(staff)["code"]
    phone, _ = make()
    enter(phone, old)
    household = phone.post("/api/v1/households", json={"dong_code": DONG}).json()

    new = issue(staff, household="H-01")
    assert new["household"] == "H-01" and new["code"] != old
    assert enter(make()[0], old).status_code == 401
    other, _ = make()
    assert enter(other, new["code"]).status_code == 204
    assert other.get("/api/v1/households/current").json()["id"] == household["id"]
    assert new["sessions_ended"] == 1
    assert phone.get("/api/v1/households/current").status_code == 401  # old devices signed out
    assert enter(phone, new["code"]).status_code == 204  # and come back with the new code
    assert phone.get("/api/v1/households/current").json()["id"] == household["id"]
    assert len(staff.get("/api/v1/admin/codes").json()["items"]) == 1


def test_one_device_does_not_lock_its_neighbours_on_the_same_ip(harness):
    """Homes behind one IP (a building's Wi-Fi, a proxy) each get their own 5 tries; the IP as a
    whole gets a looser cap so clearing cookies does not give unlimited guesses."""
    make, _, password = harness
    staff, app = make()
    admin(staff, password)
    code = issue(staff)["code"]
    typo = TestClient(app)
    for _ in range(5):
        assert enter(typo, "ZZZZZZ").status_code == 401
    assert enter(typo, "ZZZZZZ").status_code == 429
    assert enter(TestClient(app), code).status_code == 204  # neighbour, same IP
    for _ in range(app.state.settings.login_ip_max_failures - 5):
        assert enter(TestClient(app), "ZZZZZZ").status_code == 401  # fresh "device" each time
    assert enter(TestClient(app), code).status_code == 429  # IP cap reached


def test_client_ip_trusts_only_the_configured_proxy_hops():
    class Request:
        def __init__(self, forwarded):
            self.client = type("Peer", (), {"host": "10.0.0.1"})()
            self.headers = {"x-forwarded-for": forwarded} if forwarded else {}

    spoofed = Request("6.6.6.6, 203.0.113.7")  # client wrote 6.6.6.6, our proxy added .7
    assert participation.client_ip(spoofed, 0) == "10.0.0.1"
    assert participation.client_ip(spoofed, 1) == "203.0.113.7"
    assert participation.client_ip(spoofed, 2) == "6.6.6.6"
    assert participation.client_ip(Request(""), 1) == "10.0.0.1"  # header missing


def test_issue_codes_script_writes_notices_only(harness, tmp_path, monkeypatch, capsys):
    import importlib.util
    import sys
    from pathlib import Path

    make, _, password = harness
    staff, app = make()
    settings = app.state.settings
    monkeypatch.setenv("APP_MODE", "live")
    # Follow the schema-isolated engine selected by TEST_DATABASE_URL as well as SQLite.
    monkeypatch.setenv("DATABASE_URL", app.state.engine.url.render_as_string(hide_password=False))
    monkeypatch.setenv("SESSION_SECRET", settings.session_secret.get_secret_value())
    out = tmp_path / "notices.html"
    monkeypatch.setattr(sys, "argv", ["issue_codes", "--count", "3", "--out", str(out)])
    path = Path(__file__).resolve().parents[2] / "scripts" / "issue_codes.py"
    spec = importlib.util.spec_from_file_location("issue_codes", path)
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    assert script.main() == 0

    page = out.read_text(encoding="utf-8")
    codes = [
        line.split(">")[1].split("<")[0] for line in page.splitlines() if 'class="code"' in line
    ]
    assert len(set(codes)) == 3
    printed = capsys.readouterr().out
    assert not any(code in printed for code in codes)  # codes only in the notice file
    admin(staff, password)
    assert [r["status"] for r in staff.get("/api/v1/admin/codes").json()["items"]] == ["unused"] * 3
    assert enter(make()[0], codes[0]).status_code == 204


def test_replace_unused_code(harness):
    make, _, password = harness
    staff, _ = make()
    admin(staff, password)
    first = issue(staff)
    second = issue(staff, replaces=first["code_id"])
    assert enter(make()[0], first["code"]).status_code == 401
    assert enter(make()[0], second["code"]).status_code == 204
    items = staff.get("/api/v1/admin/codes").json()["items"]
    assert [r["code_id"] for r in items] == [second["code_id"]]
    assert staff.post("/api/v1/admin/codes", json={"replaces": first["code_id"]}).status_code == 404
    assert staff.post("/api/v1/admin/codes", json={"household": "H-99"}).status_code == 404


def test_admin_code_endpoints_need_admin_and_never_list_codes(harness):
    make, _, password = harness
    client, app = make()
    assert client.get("/api/v1/admin/codes").status_code == 401
    assert client.post("/api/v1/admin/codes", json={}).status_code == 401
    admin(client, password)
    code = issue(client)["code"]
    assert code not in client.get("/api/v1/admin/codes").text
    with app.state.session_factory() as db:
        row = db.scalars(select(ParticipationCode)).one()
        assert code not in repr(vars(row)) and len(row.code_hash) == 64


def test_live_rejects_sessions_without_a_code(harness):
    """Households registered before codes existed must get one from the admin."""
    make, now, password = harness
    client, app = make()
    with app.state.session_factory() as db:
        db.add(
            Household(
                id="legacy",
                mode="live",
                dong_code=DONG,
                has_cooling="unknown",
                heating_type="unknown",
                housing_type="unknown",
                created_at=now[0],
                updated_at=now[0],
            )
        )
        db.add(
            SessionRow(
                id="s-legacy",
                household_id="legacy",
                mode="live",
                created_at=now[0],
                expires_at=now[0] + timedelta(days=1),
            )
        )
        db.commit()
    from itsdangerous import URLSafeTimedSerializer

    token = URLSafeTimedSerializer(
        app.state.settings.session_secret.get_secret_value(), salt="household"
    ).dumps("s-legacy")
    client.cookies.set("onjip_session", token)
    assert client.get("/api/v1/households/current").status_code == 401

    admin(client, password)
    assert client.get("/api/v1/admin/codes").json()["items"][0]["status"] == "none"
    code = issue(client, household="H-01")["code"]
    phone, _ = make()
    enter(phone, code)
    assert phone.get("/api/v1/households/current").json()["id"] == "legacy"


def test_demo_keeps_codeless_start_and_codes_are_per_mode(harness):
    make, _, password = harness
    live, _ = make("live")
    admin(live, password)
    live_code = issue(live)["code"]
    demo, _ = make("demo")
    assert demo.post("/api/v1/households", json={}).status_code == 201  # 코드 없이 시연 보기
    assert enter(make("demo")[0], live_code).status_code == 401
    admin(demo, password)
    demo_code = issue(demo)["code"]
    visitor, _ = make("demo")
    assert enter(visitor, demo_code).status_code == 204
    assert visitor.post("/api/v1/households", json={}).status_code == 201
    assert enter(make("live")[0], demo_code).status_code == 401


def test_pending_code_expires(harness, monkeypatch):
    make, now, password = harness
    staff, _ = make()
    admin(staff, password)
    code = issue(staff)["code"]
    phone, _ = make()
    enter(phone, code)
    now[0] += timedelta(hours=2)  # CODE_PENDING_TTL_S default 1 hour
    # 서명 쿠키의 시각은 itsdangerous 가 실제 시계로 잰다. 실제로 기다리면 부하에 따라 흔들리므로
    # 서명 검증 쪽 시계만 2시간 뒤로 옮겨 만료시킨다(서버 설정 1시간은 그대로).
    from itsdangerous.timed import TimestampSigner

    real = TimestampSigner.get_timestamp
    monkeypatch.setattr(TimestampSigner, "get_timestamp", lambda self: real(self) + 7200)
    assert phone.post("/api/v1/households", json={}).status_code == 401
    assert enter(phone, code).status_code == 204  # the code itself still works
    assert phone.post("/api/v1/households", json={}).status_code == 201
