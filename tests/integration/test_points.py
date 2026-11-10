"""뽀송 캐시: 행동 기준 적립 (D-034). 외부 호출 없음."""

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import yaml
from app.db.models import PointLedger
from app.domain.enums import EnvKey
from app.points import load_points_config
from sqlalchemy import func, select
from test_living_home import Forecast, live
from test_qa_fixes import WEATHER, answer, harness, home, indoor, register  # noqa: F401

ROOT = Path(__file__).resolve().parents[2]
MORNING = datetime(2026, 8, 3, 0, 0, tzinfo=UTC)  # 09:00 KST


def points(client):
    r = client.get("/api/v1/points")
    assert r.status_code == 200, r.text
    return r.json()


def done(client, code):
    return client.post(f"/api/v1/living-cards/{code}/done")


def ledger_count(client):
    with client.app.state.session_factory() as db:
        return db.scalar(select(func.count()).select_from(PointLedger))


@pytest.fixture
def client_now(harness):  # noqa: F811
    client, now = live(harness, Forecast())
    now[0] = MORNING
    register(client)
    return client, now


# ---------- 4단계 권고의 '했어요' ----------


def test_done_on_ventilate_earns_points_once(client_now):
    client, _ = client_now
    indoor(client, 27.0)  # 바깥 17℃ → 환기
    body = home(client)
    assert body["recommendation"]["action_code"] == "VENTILATE"
    assert body["points"] == {
        "balance": 0,
        "today_earned": 0,
        "daily_cap": 100,
        "action_points": 30,
    }
    rec = body["recommendation"]["recommendation_id"]
    first = answer(client, rec)
    assert first.status_code == 201 and first.json()["points_awarded"] == 30
    again = answer(client, rec)  # 같은 idempotency key
    assert again.status_code == 200 and again.json()["points_awarded"] == 0
    after = home(client)["points"]
    assert (after["balance"], after["today_earned"], after["action_points"]) == (30, 30, 0)
    assert ledger_count(client) == 1


@pytest.mark.parametrize("response", ["difficult", "later"])
def test_only_done_earns(client_now, response):
    client, _ = client_now
    indoor(client, 27.0)
    rec = home(client)["recommendation"]["recommendation_id"]
    reason = "other" if response == "difficult" else None
    assert answer(client, rec, response, reason).json()["points_awarded"] == 0
    assert points(client)["balance"] == 0


def test_cooling_and_safety_never_earn_and_points_are_hidden(client_now, monkeypatch):
    client, now = client_now
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 31.0)  # 바깥이 더 더워 환기로 식힐 수 없다
    assert (
        client.patch("/api/v1/households/current", json={"has_cooling": "yes"}).status_code == 200
    )
    now[0] += timedelta(minutes=1)
    indoor(client, 28.5)  # [3단계] 냉방 권고
    body = home(client)
    assert body["recommendation"]["action_code"] == "USE_COOLING"
    assert body["points"]["action_points"] == 0  # 냉방에는 포인트가 걸리지 않는다
    assert answer(client, body["recommendation"]["recommendation_id"]).json()["points_awarded"] == 0
    now[0] += timedelta(minutes=1)
    indoor(client, 31.0)  # [4단계] 안전 가드레일
    danger = home(client)
    assert "HEAT_RISK_GUARDRAIL" in danger["recommendation"]["reason_codes"]
    assert danger["points"] is None and danger["living_cards"] == []
    assert (
        answer(client, danger["recommendation"]["recommendation_id"]).json()["points_awarded"] == 0
    )
    assert ledger_count(client) == 0


def test_expired_recommendation_does_not_earn(client_now):
    client, now = client_now
    indoor(client, 27.0)
    rec = home(client)["recommendation"]["recommendation_id"]
    now[0] += timedelta(minutes=client.app.state.rules.recommendation_valid_min + 1)
    assert answer(client, rec).json()["points_awarded"] == 0
    assert ledger_count(client) == 0


def test_daily_cap_gives_only_what_is_left_then_resets_next_day(client_now, monkeypatch):
    client, now = client_now
    cap = client.app.state.points_config.daily_cap
    earned = []
    for i in range(5):
        now[0] += timedelta(minutes=5)
        monkeypatch.setitem(WEATHER, EnvKey.PTY, i % 2)  # 환기(30) ↔ 창문 닫기(20)
        indoor(client, 27.0)
        rec = home(client)["recommendation"]["recommendation_id"]
        earned.append(answer(client, rec).json()["points_awarded"])
    assert earned == [30, 20, 30, 20, 0] and sum(earned) == cap
    assert points(client)["today_earned"] == cap
    now[0] += timedelta(days=1)
    monkeypatch.setitem(WEATHER, EnvKey.PTY, 0)
    indoor(client, 27.0)
    rec = home(client)["recommendation"]["recommendation_id"]
    assert answer(client, rec).json()["points_awarded"] == 30
    body = points(client)
    assert (body["balance"], body["today_earned"]) == (cap + 30, 30)


# ---------- 생활 카드의 '했어요' ----------


def test_living_card_done_earns_once_per_day(client_now):
    client, now = client_now
    (card,) = home(client)["living_cards"]
    assert (card["code"], card["points"], card["done_today"]) == ("LAUNDRY_OK", 20, False)
    first = done(client, "LAUNDRY_OK")
    assert first.status_code == 200
    assert first.json() == {
        "code": "LAUNDRY_OK",
        "points_awarded": 20,
        "already_done": False,
        "balance": 20,
    }
    again = done(client, "LAUNDRY_OK").json()
    assert (again["points_awarded"], again["already_done"], again["balance"]) == (0, True, 20)
    assert home(client)["living_cards"][0]["done_today"] is True
    now[0] += timedelta(days=1)
    assert home(client)["living_cards"][0]["done_today"] is False
    assert done(client, "LAUNDRY_OK").json()["points_awarded"] == 20


def test_cannot_claim_a_card_that_is_not_showing(client_now):
    client, _ = client_now
    assert done(client, "CONDENSATION_VENT").status_code == 409  # 지금 나가고 있지 않은 카드
    assert done(client, "NOT_A_CARD").status_code == 422
    assert ledger_count(client) == 0
    other = type(client)(client.app)
    assert other.post("/api/v1/living-cards/LAUNDRY_OK/done").status_code == 401
    assert other.get("/api/v1/points").status_code == 401


def test_points_listing_is_per_household_and_marks_not_redeemable(client_now):
    client, _ = client_now
    done(client, "LAUNDRY_OK")
    body = points(client)
    assert body["enabled"] is True and body["redeemable"] is False
    assert body["points_version"] == client.app.state.points_config.points_version
    assert [(e["kind"], e["code"], e["points"]) for e in body["recent"]] == [
        ("living", "LAUNDRY_OK", 20)
    ]
    other = type(client)(client.app)
    register(other)
    assert points(other)["balance"] == 0 and points(other)["recent"] == []


def test_points_can_be_switched_off_for_a_mode(client_now, monkeypatch):
    client, _ = client_now
    monkeypatch.setattr(client.app.state.points_config, "enabled_modes", [])
    indoor(client, 27.0)
    body = home(client)
    assert body["points"] is None and all(c["points"] == 0 for c in body["living_cards"])
    assert answer(client, body["recommendation"]["recommendation_id"]).json()["points_awarded"] == 0
    assert points(client)["enabled"] is False


# ---------- 설정 ----------


def test_config_refuses_points_for_cooling_shelter_heating(tmp_path):
    raw = yaml.safe_load((ROOT / "config" / "points_v1.yaml").read_text(encoding="utf-8"))
    assert not {"USE_COOLING", "GO_SHELTER", "USE_HEATING"} & set(raw["action_points"])
    for action in ("USE_COOLING", "GO_SHELTER", "USE_HEATING"):
        data = yaml.safe_load(yaml.safe_dump(raw))
        data["action_points"][action] = 10
        path = tmp_path / "points.yaml"
        path.write_text(yaml.safe_dump(data), encoding="utf-8")
        with pytest.raises(ValueError):
            load_points_config(path)


def test_migration_0009_matches_model_and_reverses(tmp_path, monkeypatch):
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
    command.upgrade(config, "0008")
    assert "point_ledger" not in inspect(engine).get_table_names()
    command.upgrade(config, "head")
    migrated = {c["name"]: c["nullable"] for c in inspect(engine).get_columns("point_ledger")}
    model = {c.name: c.nullable for c in Base.metadata.tables["point_ledger"].columns}
    assert migrated == model
    command.downgrade(config, "0008")
    assert "point_ledger" not in inspect(engine).get_table_names()
    engine.dispose()
