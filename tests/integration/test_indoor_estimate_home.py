"""D-051: 추정 실내온도가 홈 응답과 권고에 연결되는지. 외부 호출 없음."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.db.models import EnvironmentSnapshotRow, OutdoorHourly
from sqlalchemy import select
from test_qa_fixes import DONG, harness, home, indoor, register  # noqa: F401

SUMMER_NIGHT = datetime(2026, 8, 5, 12, 20, tzinfo=UTC)  # 한국 시간 8월 5일 21:20
APARTMENT = "TM_BLDG_INFO.1088180"  # 수원 장안구 연무동 13층 아파트, 1999년 사용승인
PROFILE = dict(housing_type="apartment", building_id=APARTMENT, floor=8, window_direction="S")


def seed_history(app, now, hours=73, temp=30.0):
    region = app.state.registry.get(DONG)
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


def test_demo_has_no_estimate(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    register(client)
    assert home(client)["indoor_thermal"] is None
