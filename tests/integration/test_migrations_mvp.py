"""마이그레이션 0010(뽀송 캐시 폐지·생활 카드 기록 분리)과 0011(가입 문항·끈적함)."""

from alembic import command
from alembic.config import Config
from app.db.models import Base
from sqlalchemy import create_engine, inspect, text


def alembic(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'migrate.sqlite'}"
    monkeypatch.setenv("APP_MODE", "live")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SESSION_SECRET", "x" * 40)
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url)
    return config, create_engine(url)


def columns(engine, table):
    return {c["name"]: c["nullable"] for c in inspect(engine).get_columns(table)}


def model_columns(table):
    return {c.name: c.nullable for c in Base.metadata.tables[table].columns}


def test_0010_moves_living_done_records_and_drops_the_ledger(tmp_path, monkeypatch):
    config, engine = alembic(tmp_path, monkeypatch)
    command.upgrade(config, "0009")
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO households (id, mode, has_cooling, heating_type, housing_type,"
                " created_at, updated_at) VALUES ('h1', 'live', 'yes', 'unknown', 'unknown',"
                " '2026-08-03 00:00:00', '2026-08-03 00:00:00')"
            )
        )
        for key, kind, code in (
            ("living:LAUNDRY_OK:2026-08-03", "living", "LAUNDRY_OK"),
            ("action:r1", "action", "VENTILATE"),
        ):
            conn.execute(
                text(
                    "INSERT INTO point_ledger (id, household_id, mode, source_key, kind, code,"
                    " points, points_version, created_at) VALUES (:id, 'h1', 'live', :key, :kind,"
                    " :code, 20, 'points-v1.0', '2026-08-03 00:00:00')"
                ),
                {"id": key, "key": key, "kind": kind, "code": code},
            )
    command.upgrade(config, "head")
    tables = inspect(engine).get_table_names()
    assert "point_ledger" not in tables
    assert columns(engine, "living_card_events") == model_columns("living_card_events")
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT household_id, code, kst_date, living_version FROM living_card_events")
        ).all()
    # 생활 카드 기록만 옮긴다. 4단계 권고의 '했어요'는 원래 action_events 에 있다.
    assert rows == [("h1", "LAUNDRY_OK", "2026-08-03", "migrated-from:points-v1.0")]
    command.downgrade(config, "0009")
    tables = inspect(engine).get_table_names()
    assert "point_ledger" in tables and "living_card_events" not in tables
    engine.dispose()


def test_0011_adds_nullable_inputs_matching_the_model(tmp_path, monkeypatch):
    config, engine = alembic(tmp_path, monkeypatch)
    command.upgrade(config, "head")
    household = columns(engine, "households")
    assert household == model_columns("households")
    for name in ("pays_electricity_separately", "floor", "window_direction", "building_id"):
        assert household[name] is True
    assert columns(engine, "indoor_observations") == model_columns("indoor_observations")
    command.downgrade(config, "0010")
    assert "floor" not in columns(engine, "households")
    assert "stickiness" not in columns(engine, "indoor_observations")
    command.upgrade(config, "head")
    engine.dispose()
