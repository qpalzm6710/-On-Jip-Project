"""가구 위치: 선택 입력, 약 100m 단위로 뭉개 저장 (D-035). 외부 호출 없음."""

import json

from app.db.models import Household, RecommendationRow
from sqlalchemy import func, select
from test_qa_fixes import DONG, harness, home, register  # noqa: F401

# 시험용 등록부의 행궁동 대표점: lon 127.0147, lat 37.2812
NEAR = {"lat": 37.28346219, "lon": 127.01678834}
URL = "/api/v1/households/current/location"


def enabled(harness, mode="demo"):  # noqa: F811
    """가구 위치를 켠 배포. 기본은 꺼짐이다."""
    make, _, password = harness
    client, app = make(mode)
    app.state.settings.household_location_enabled = True
    return client, password


def stored(client):
    with client.app.state.session_factory() as db:
        row = db.scalar(select(Household))
        return row.loc_lat, row.loc_lon


def test_location_is_rounded_and_never_returned(harness):  # noqa: F811
    client, _ = enabled(harness)
    assert client.put(URL, json=NEAR).status_code == 401  # 세션 없이 불가
    assert register(client)["location_set"] is False
    r = client.put(URL, json=NEAR)
    assert r.status_code == 200, r.text
    assert r.json()["location_set"] is True
    assert stored(client) == (37.283, 127.017)  # 정확한 좌표는 저장하지 않는다
    for body in (r.json(), client.get("/api/v1/households/current").json(), home(client)):
        text = json.dumps(body)
        assert "37.283" not in text and "127.017" not in text and "loc_" not in text


def test_location_needs_a_matching_dong(harness):  # noqa: F811
    client, _ = enabled(harness)
    assert client.post("/api/v1/households", json={"dong_code": None}).status_code == 201
    assert client.put(URL, json=NEAR).status_code == 422  # 동네를 모르면 받지 않는다
    assert client.patch("/api/v1/households/current", json={"dong_code": DONG}).status_code == 200
    far = {"lat": 37.75, "lon": 127.05}  # 의정부 쪽: 고른 동네와 맞지 않는다
    assert client.put(URL, json=far).status_code == 422
    assert client.put(URL, json={"lat": 91, "lon": 127}).status_code == 422
    assert stored(client) == (None, None)
    # 위치로 동네를 대신 정하지 않는다 (AGENTS.md 8)
    assert client.get("/api/v1/households/current").json()["dong_code"] == DONG


def test_delete_and_dong_change_clear_the_location(harness):  # noqa: F811
    client, _ = enabled(harness)
    register(client)
    client.put(URL, json=NEAR)
    kept = client.patch("/api/v1/households/current", json={"has_cooling": "yes"}).json()
    assert kept["location_set"] is True  # 다른 항목을 고쳐도 위치는 그대로
    same = client.patch("/api/v1/households/current", json={"dong_code": DONG}).json()
    assert same["location_set"] is True  # 같은 동네를 다시 고른 것은 변경이 아니다
    cleared = client.patch("/api/v1/households/current", json={"dong_code": None}).json()
    assert cleared["location_set"] is False and stored(client) == (None, None)
    client.patch("/api/v1/households/current", json={"dong_code": DONG})
    client.put(URL, json=NEAR)
    assert client.delete(URL).json()["location_set"] is False
    assert stored(client) == (None, None)
    assert client.delete(URL).status_code == 200  # 없어도 같은 결과


def test_home_shows_vicinity_summary_only_when_location_is_set(harness):  # noqa: F811
    client, _ = enabled(harness)
    register(client)
    before = home(client)
    assert before["home_context"] is None
    client.put(URL, json=NEAR)
    after = home(client)
    context = after["home_context"]
    assert context["source"] == "demo" and context["direction"] == "unconfirmed"
    assert (context["value"], context["sample_count"], context["nodata_count"]) == (8.0, 8, 1)
    assert after["region_context"]["value"] == before["region_context"]["value"]  # 동 요약은 그대로
    # 위치는 4단계 판단의 입력이 아니다: 권고를 새로 만들지 않는다.
    rec = "recommendation_id"
    assert after["recommendation"][rec] == before["recommendation"][rec]
    with client.app.state.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(RecommendationRow)) == 1


def test_live_without_platform_key_has_no_vicinity_summary(harness):  # noqa: F811
    client, _ = enabled(harness, "live")
    register(client)
    assert client.put(URL, json=NEAR).status_code == 200
    assert home(client)["home_context"] is None  # 지어내지 않는다


def test_admin_views_do_not_expose_location(harness):  # noqa: F811
    client, password = enabled(harness)
    register(client)
    client.put(URL, json=NEAR)
    assert client.post("/api/v1/admin/session", json={"password": password}).status_code in (
        200,
        204,
    )
    for path in ("/api/v1/admin/summary", "/api/v1/admin/records", "/api/v1/admin/codes"):
        r = client.get(path)
        if r.status_code == 200:
            assert "37.283" not in r.text and "127.017" not in r.text and "loc_" not in r.text


def test_location_is_off_by_default_but_can_still_be_deleted(harness):  # noqa: F811
    make, _, _ = harness
    client, app = make("demo")
    assert register(client)["location_available"] is False
    assert client.put(URL, json=NEAR).status_code == 404  # 꺼 둔 배포는 위치를 받지 않는다
    assert stored(client) == (None, None)
    app.state.settings.household_location_enabled = True
    assert client.put(URL, json=NEAR).json()["location_available"] is True
    app.state.settings.household_location_enabled = False  # 운영 중에 껐다
    assert home(client)["home_context"] is None  # 저장돼 있어도 쓰지 않는다
    assert client.delete(URL).json()["location_set"] is False  # 지우는 것은 언제나 된다
    assert stored(client) == (None, None)


def test_migration_0010_adds_nullable_columns(tmp_path, monkeypatch):
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, inspect

    url = f"sqlite:///{tmp_path / 'migrate.sqlite'}"
    monkeypatch.setenv("APP_MODE", "live")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SESSION_SECRET", "x" * 40)
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url)
    engine = create_engine(url)

    def columns():
        return {c["name"]: c["nullable"] for c in inspect(engine).get_columns("households")}

    command.upgrade(config, "0009")
    assert "loc_lat" not in columns()
    command.upgrade(config, "head")
    assert columns()["loc_lat"] is True and columns()["loc_lon"] is True
    command.downgrade(config, "0009")
    assert "loc_lat" not in columns()
    engine.dispose()
