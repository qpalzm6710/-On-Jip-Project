"""D-051: 추정 실내온도가 홈 응답과 권고에 연결되는지. 외부 호출 없음."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.db.models import EnvironmentSnapshotRow, OutdoorHourly
from sqlalchemy import select
from test_qa_fixes import DONG, harness, home, indoor, register  # noqa: F401

SUMMER_NIGHT = datetime(2026, 8, 5, 12, 20, tzinfo=UTC)  # 한국 시간 8월 5일 21:20
APARTMENT = "TM_BLDG_INFO.1088180"  # 수원 장안구 연무동 13층 아파트, 1999년 사용승인
PROFILE = dict(housing_type="apartment", building_id=APARTMENT, floor=8, window_direction="S")


def seed_history(app, now, hours=73, temp=30.0, dong=DONG):
    region = app.state.registry.get(dong)
    end = now.replace(minute=0, second=0, microsecond=0)
    with app.state.session_factory() as db:
        have = {row.hour_utc.replace(tzinfo=UTC) for row in db.scalars(select(OutdoorHourly))}
        for k in range(hours):
            if end - timedelta(hours=k) in have:
                continue  # 홈을 먼저 열어 이미 쌓인 시간
            db.add(
                OutdoorHourly(
                    id=str(uuid4()),
                    mode="live",
                    nx=region.nx,
                    ny=region.ny,
                    hour_utc=end - timedelta(hours=k),
                    temp_c=temp,
                    sky=1,
                    updated_at=now,
                )
            )
        db.commit()


def test_estimate_drives_ventilation_advice_and_level(harness):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    now[0] = SUMMER_NIGHT
    register(client, **PROFILE)
    seed_history(app, now[0])  # 사흘 내내 30℃였고, 지금 바깥은 17℃(시험용 관측값)
    body = home(client)
    thermal = body["indoor_thermal"]
    assert thermal["valid"] is True and thermal["current"] == "high"
    assert thermal["used_for_advice"] is True and thermal["reason"] is None
    assert not any(key in thermal for key in ("value", "value_c", "temp_c"))  # 숫자는 싣지 않는다
    recommendation = body["recommendation"]
    assert recommendation["action_code"] == "VENTILATE"
    assert "INDOOR_ESTIMATED" in recommendation["reason_codes"]
    assert body["indoor"] is None  # 직접 입력한 집 안 온도는 없다
    with app.state.session_factory() as db:
        stored = db.scalars(select(EnvironmentSnapshotRow)).all()[-1].values_json
    assert stored["indoor_estimate"]["scenario"] == "NOAC_NIGHTVENT"  # 판단 근거는 남긴다


def test_measured_temperature_replaces_the_estimate(harness):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    now[0] = SUMMER_NIGHT
    register(client, **PROFILE)
    seed_history(app, now[0])
    indoor(client, 24.0)
    body = home(client)
    assert body["indoor_thermal"]["used_for_advice"] is False
    assert "INDOOR_ESTIMATED" not in body["recommendation"]["reason_codes"]
    assert body["recommendation"]["action_code"] != "VENTILATE"  # 실측 24℃는 환기 시작 온도 아래


def test_reasons_when_the_estimate_cannot_be_made(harness):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    now[0] = SUMMER_NIGHT
    register(client, **PROFILE)
    assert home(client)["indoor_thermal"]["reason"] == "INSUFFICIENT_HISTORY"
    seed_history(app, now[0])
    client.patch("/api/v1/households/current", json={"floor": 1})
    now[0] += timedelta(minutes=1)
    assert home(client)["indoor_thermal"]["reason"] == "UNSUPPORTED_BUILDING"
    client.patch("/api/v1/households/current", json={"floor": 8, "housing_type": "detached"})
    now[0] += timedelta(minutes=1)
    thermal = home(client)["indoor_thermal"]
    assert thermal["reason"] == "UNSUPPORTED_BUILDING" and thermal["current"] is None


def test_out_of_season_is_reported(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("live")  # 시계는 10월
    register(client, **PROFILE)
    assert home(client)["indoor_thermal"]["reason"] == "OUT_OF_SEASON"


def test_home_records_outdoor_history(harness):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    now[0] = SUMMER_NIGHT
    register(client, **PROFILE)
    home(client)
    now[0] += timedelta(hours=1)
    home(client)
    with app.state.session_factory() as db:
        rows = db.scalars(select(OutdoorHourly)).all()
    assert len(rows) == 2 and all(row.temp_c == 17.0 for row in rows)


def scene(client, name):
    r = client.put("/api/v1/demo/scenario", json={"scenario": name})
    assert r.status_code in (200, 204), r.text


def test_demo_shows_a_labelled_sample_with_periods(harness):  # noqa: F811
    """D-055: 시연은 2026년 8월 폭염 기간의 기상으로 계산한 예시를 보인다."""
    make, _, _ = harness
    client, _ = make("demo")
    register(client)  # 건물·층·창 방향이 없으면 예시 집 조건으로 계산한다
    thermal = home(client)["indoor_thermal"]
    assert thermal["sample"] is True and thermal["valid"] is True
    assert thermal["current"] in ("low", "mid", "high")
    assert [p["key"] for p in thermal["periods"]] == ["morning", "afternoon", "evening"]
    assert all(p["level"] in ("low", "mid", "high") for p in thermal["periods"])
    assert thermal["used_for_advice"] is False  # 기본 장면은 시연용 집 안 온도로 판단한다
    # D-058: 절대 수준은 폭염일이라 종일 '높음'이지만, 그날 안에서의 상대 수준은 시간대마다 다르다.
    assert {p["level"] for p in thermal["periods"]} == {"high"}
    assert thermal["peak_period"] == "afternoon"
    relative = {p["key"]: p["relative"] for p in thermal["periods"]}
    assert relative["afternoon"] == "high" and thermal["current_relative"] in ("low", "mid", "high")
    assert relative["morning"] != "high"  # 시간대 평균으로 보므로 오전과 오후가 구분된다
    assert not any(key in thermal for key in ("value", "value_c", "temp_c"))


def test_demo_estimate_scene_advises_ventilation_from_the_estimate(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    register(client)
    scene(client, "estimate_night")
    body = home(client)
    assert body["indoor"] is None  # 집 안 온도 입력이 없는 장면
    assert body["recommendation"]["action_code"] == "VENTILATE"
    assert "INDOOR_ESTIMATED" in body["recommendation"]["reason_codes"]
    thermal = body["indoor_thermal"]
    assert (thermal["sample"], thermal["used_for_advice"], thermal["current"]) == (
        True,
        True,
        "high",
    )


def test_other_demo_scenes_do_not_use_the_estimate_for_advice(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    register(client)
    scene(client, "no_indoor")
    body = home(client)
    assert "INDOOR_ESTIMATED" not in body["recommendation"]["reason_codes"]
    assert body["recommendation"]["action_code"] != "VENTILATE"
    assert body["indoor_thermal"]["sample"] is True  # 수준 표시는 예시로 보인다


def test_alert_flag_scenes_have_no_sample(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    register(client)
    scene(client, "cold_alert")
    assert home(client)["indoor_thermal"] is None


def test_live_never_gets_the_demo_sample(harness):  # noqa: F811
    make, _, _ = harness
    client, app = make("live")
    register(client, **PROFILE)
    assert app.state.demo_history is None
    assert home(client)["indoor_thermal"]["sample"] is False


# ---------- D-068 건물을 연결하지 않은 아파트 ----------

ENTERED = dict(
    housing_type="apartment",
    floor=8,
    window_direction="S",
    built_year=1999,
    is_top_floor="no",
)


def test_apartment_without_a_linked_building_is_estimated_from_entered_year(harness):  # noqa: F811
    """건물 자료가 없는 동네의 아파트도 준공연도와 최상층 여부를 넣으면 추정을 받는다."""
    make, now, _ = harness
    client, app = make("live")
    now[0] = SUMMER_NIGHT
    created = register(client, **ENTERED)
    assert (created["built_year"], created["is_top_floor"], created["building_id"]) == (
        1999,
        "no",
        None,
    )
    seed_history(app, now[0])
    thermal = home(client)["indoor_thermal"]
    assert thermal["valid"] is True and thermal["year_source"] == "entered"
    # 같은 조건(1999년 = B구간, 중간층, 남향)의 건물을 연결한 가구와 같은 수준이 나온다.
    linked, linked_app = make("live")
    register(linked, **PROFILE)
    linked_thermal = home(linked)["indoor_thermal"]
    assert linked_thermal["year_source"] == "building"
    assert linked_thermal["current"] == thermal["current"]


def test_missing_top_floor_answer_means_no_estimate(harness):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    now[0] = SUMMER_NIGHT
    register(client, **{**ENTERED, "is_top_floor": None})
    seed_history(app, now[0])
    thermal = home(client)["indoor_thermal"]
    assert (thermal["valid"], thermal["reason"], thermal["year_source"]) == (
        False,
        "INPUT_MISSING",
        None,
    )
    # 답을 넣으면 그때부터 계산한다.
    patched = client.patch("/api/v1/households/current", json={"is_top_floor": "yes"})
    assert patched.status_code == 200 and patched.json()["is_top_floor"] == "yes"
    now[0] += timedelta(minutes=1)
    assert home(client)["indoor_thermal"]["valid"] is True


def test_built_year_out_of_range_is_rejected(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("live")
    register(client)
    assert client.patch("/api/v1/households/current", json={"built_year": 1800}).status_code == 422
    assert client.patch("/api/v1/households/current", json={"built_era": "Z"}).status_code == 422


def test_same_scene_gives_different_advice_by_house_profile(harness):  # noqa: F811
    """D-076: 발표 시연. 같은 장면에서 집 조건이 다르면 실제 홈 판단이 갈린다.

    A집(1990년 이전·최상층·남향)은 환기 알림 대상,
    B집(2018년 이후·중간층·북향)은 체감 확인과 온도 재기 요청.
    이 시험이 깨지면 HANDOFF 0-1의 발표 시연 순서를 다시 확인한다.
    """
    from fastapi.testclient import TestClient

    make, _, _ = harness
    first, app = make("demo")
    house_a = dict(window_direction="S", built_era="A", is_top_floor="yes")
    house_b = dict(window_direction="N", built_era="E", is_top_floor="no")
    seen = {}
    for name, profile, client in (("A", house_a, first), ("B", house_b, TestClient(app))):
        register(client, housing_type="apartment", floor=8, **profile)
        scene(client, "estimate_night")
        body = home(client)
        rec, thermal = body["recommendation"], body["indoor_thermal"]
        seen[name] = (rec["action_code"], thermal["measure_suggested"])
    assert seen == {"A": ("VENTILATE", True), "B": ("CHECK_COMFORT", True)}


PAJU = "4148025000"  # 파주시 문산읍


def test_apartment_outside_suwon_is_estimated(harness):  # noqa: F811
    """D-083: 수원 밖 경기도 동네의 아파트도 그 동네의 외기 이력으로 추정을 받는다."""
    make, now, _ = harness
    client, app = make("live")
    now[0] = SUMMER_NIGHT
    register(client, **ENTERED)
    moved = client.patch("/api/v1/households/current", json={"dong_code": PAJU})
    assert moved.status_code == 200, moved.text
    seed_history(app, now[0], dong=PAJU)
    thermal = home(client)["indoor_thermal"]
    assert thermal["valid"] is True and thermal["year_source"] == "entered"
