"""Master integration: demo refresh keeps the same recommendation and stored answers."""

from datetime import UTC, datetime

from app.main import create_app
from app.settings import Settings
from fastapi.testclient import TestClient

CSV = (
    "dong_code,sido,sigungu,eupmyeondong,nx,ny,lon,lat\n"
    "4111156000,경기도,수원시장안구,파장동,60,121,127.0,37.3\n"
)


def make_client(tmp_path, mode="demo", clock=None):
    csv = tmp_path / "grid.csv"
    csv.write_text(CSV, encoding="utf-8")
    s = Settings(
        APP_MODE=mode,
        SESSION_SECRET="s" * 32,
        ADMIN_DEMO_PASSWORD="pw-demo",
        DATABASE_URL=f"sqlite:///{(tmp_path / 'db.sqlite').as_posix()}",
        REGION_CSV_PATH=str(csv),
    )
    overrides = {"clock": clock} if clock else None
    return TestClient(create_app(s, deps_overrides=overrides))


def test_demo_refresh_reuses_recommendation_and_keeps_answer(tmp_path):
    times = iter(
        [datetime(2026, 10, 26, 1, m, tzinfo=UTC) for m in (5, 6, 7, 8, 9, 10, 11, 12, 13, 14)]
    )
    c = make_client(tmp_path, clock=lambda: next(times))
    assert c.post("/api/v1/households", json={"dong_code": "4111156000"}).status_code == 201
    first = c.get("/api/v1/home").json()
    rec = first["recommendation"]["recommendation_id"]
    assert first["recommendation"]["action_code"] == "VENTILATE"
    body = {"response": "difficult", "reason": "cost_concern", "idempotency_key": f"{rec}:action"}
    assert c.post(f"/api/v1/recommendations/{rec}/actions", json=body).status_code == 201
    assert c.post(f"/api/v1/recommendations/{rec}/actions", json=body).status_code == 200
    again = c.get("/api/v1/home").json()
    assert again["recommendation"]["recommendation_id"] == rec
    assert again["my_responses"]["action"] == "difficult"


def test_demo_scenarios_change_guidance(tmp_path):
    c = make_client(tmp_path)
    # [4단계]는 냉방기 보유 여부로 갈린다. '있어요' 가구로 등록해 냉방 분기를 본다.
    c.post("/api/v1/households", json={"dong_code": "4111156000", "has_cooling": "yes"})
    expected = {
        # D-027: 4단계를 플래그 없이 실제 엔진으로 시연한다.
        "ventilate_ok": "VENTILATE",  # [1단계]
        "block_heat": "BLOCK_HEAT",  # [2단계]
        "cooling_required": "USE_COOLING",  # [3단계]
        "heat_guardrail": "USE_COOLING",  # [4단계]
        "rain_block": "CLOSE_WINDOW",
        "dust_block": "CLOSE_WINDOW",
        "heat_alert": "USE_COOLING",
        "cold_alert": "USE_HEATING",
        "no_indoor": "CHECK_COMFORT",
    }
    for scenario, action in expected.items():
        assert c.put("/api/v1/demo/scenario", json={"scenario": scenario}).status_code == 200
        home = c.get("/api/v1/home").json()
        assert home["recommendation"]["action_code"] == action, scenario
        assert any(n["code"] == "DEMO_DATA" for n in home["notices"])
        if scenario == "no_indoor":
            assert home["indoor"] is None
        # D-046: 무더위쉼터는 뺐다. 응답에 쉼터 목록이 없다.
        assert "shelters" not in home, scenario


def test_demo_shows_region_context(tmp_path):
    """demo 는 외부 키 없이도 지역 열환경 화면을 그대로 보여 준다 (D-027)."""
    c = make_client(tmp_path)
    c.post("/api/v1/households", json={"dong_code": "4111156000", "has_cooling": "yes"})
    assert c.put("/api/v1/demo/scenario", json={"scenario": "heat_guardrail"}).status_code == 200
    # D-046: 뺀 장면은 고를 수 없다.
    assert c.put("/api/v1/demo/scenario", json={"scenario": "shelter_needed"}).status_code == 422
    home = c.get("/api/v1/home").json()

    context = home["region_context"]
    assert context["status"] == "완료" and context["value"] is not None
    # D-045: 등급은 높을수록 덥다. 방향이 확인됐으므로 '기준 확인 중' 공지는 붙지 않는다.
    assert context["direction"] == "higher_is_worse"
    assert context["sample_count"] > 0 and context["summary_method"] == "median"
    assert not any(n["code"] == "REGION_CONTEXT_UNCONFIRMED" for n in home["notices"])

    assert "shelters" not in home  # D-046


def test_household_left_on_removed_scene_falls_back_to_default(tmp_path):
    """D-046: shelter_needed 를 골라 둔 채 남은 시연 가구도 오류 없이 기본 장면으로 열린다."""
    from app.db.models import Household

    c = make_client(tmp_path)
    created = c.post("/api/v1/households", json={"dong_code": "4111156000"}).json()
    with c.app.state.session_factory() as db:
        db.get(Household, created["id"]).demo_scenario = "shelter_needed"
        db.commit()
    home = c.get("/api/v1/home")
    assert home.status_code == 200
    assert home.json()["demo_scenario"] == "ventilate_ok"
    assert c.get("/api/v1/demo/scenarios").json()["current"] == "ventilate_ok"
