"""실내 습도 입력과 이슬점 환기 게이트의 HTTP 흐름 (DECISIONS D-029). No network."""

from datetime import UTC, datetime, timedelta

from alembic import command
from alembic.config import Config
from app.domain.enums import EnvKey
from sqlalchemy import create_engine, inspect
from test_qa_fixes import WEATHER, harness, home, register  # noqa: F401  (harness is a fixture)


def post_indoor(client, **body):
    return client.post("/api/v1/indoor-observations", json=body)


def test_humidity_is_optional_and_round_trips(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make()
    register(client)

    without = post_indoor(client, temperature_c=27)
    assert without.status_code == 201, without.text
    assert without.json()["humidity_pct"] is None
    assert home(client)["indoor"]["humidity_pct"] is None  # 모르면 null, 추정값을 채우지 않는다

    now[0] += timedelta(minutes=1)  # 가장 최근 입력이 유효 관측이다
    with_rh = post_indoor(client, temperature_c=27, humidity_pct=60)
    assert with_rh.status_code == 201, with_rh.text
    assert with_rh.json()["humidity_pct"] == 60
    assert home(client)["indoor"]["humidity_pct"] == 60


def test_impossible_humidity_is_rejected(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make()
    register(client)
    for bad in (0, -1, 100.5):
        assert post_indoor(client, temperature_c=27, humidity_pct=bad).status_code == 422


def test_dew_point_gate_changes_live_recommendation(harness, monkeypatch):  # noqa: F811
    """외기 20℃/75%: 실내 습도를 모르면 확정본 기준(70%)에 막히고, 알면 이슬점으로 판단한다."""
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 20.0)
    monkeypatch.setitem(WEATHER, EnvKey.HUMIDITY_PCT, 75)
    make, now, _ = harness
    now[0] = datetime(2026, 8, 10, 13, 0, tzinfo=UTC)
    client, _ = make()
    register(client)

    assert post_indoor(client, temperature_c=27).status_code == 201
    assert home(client)["recommendation"]["action_code"] != "VENTILATE"

    now[0] += timedelta(minutes=1)
    assert post_indoor(client, temperature_c=27, humidity_pct=60).status_code == 201
    rec = home(client)["recommendation"]
    assert rec["action_code"] == "VENTILATE"
    assert "보송" in rec["message"]

    # 실내가 더 건조하면(27℃/35% → 이슬점 약 10℃) 바깥 공기가 더 습하므로 다시 권하지 않는다.
    now[0] += timedelta(minutes=1)
    assert post_indoor(client, temperature_c=27, humidity_pct=35).status_code == 201
    assert home(client)["recommendation"]["action_code"] != "VENTILATE"


def test_migration_0006_adds_nullable_humidity_column(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'migrate.sqlite'}"
    monkeypatch.setenv("APP_MODE", "live")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SESSION_SECRET", "x" * 40)
    monkeypatch.setenv("ADMIN_DEMO_PASSWORD", "y" * 24)
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url)
    command.upgrade(config, "0005")
    engine = create_engine(url)
    assert "humidity_pct" not in {
        c["name"] for c in inspect(engine).get_columns("indoor_observations")
    }
    command.upgrade(config, "head")
    columns = {c["name"]: c for c in inspect(engine).get_columns("indoor_observations")}
    assert columns["humidity_pct"]["nullable"] is True
    command.downgrade(config, "0005")
    assert "humidity_pct" not in {
        c["name"] for c in inspect(engine).get_columns("indoor_observations")
    }
    engine.dispose()
