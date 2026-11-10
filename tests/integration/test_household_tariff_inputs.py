"""가구별 요금 입력의 HTTP 흐름과 마이그레이션 (DECISIONS D-030). No network."""

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect
from test_qa_fixes import harness, register  # noqa: F401  (harness is a fixture)

INPUTS = ("monthly_usage_kwh", "cooling_power_w", "contract_type")


def current(client):
    r = client.get("/api/v1/households/current")
    assert r.status_code == 200, r.text
    return r.json()


def patch(client, **body):
    return client.patch("/api/v1/households/current", json=body)


def test_inputs_are_optional_and_default_to_unknown(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make()
    created = register(client)
    assert all(created[key] is None for key in INPUTS)  # 모르면 null, 가정값을 채워 넣지 않는다


def test_inputs_can_be_given_at_registration(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make()
    created = register(
        client, monthly_usage_kwh=320, cooling_power_w=900, contract_type="high_voltage"
    )
    assert (created["monthly_usage_kwh"], created["cooling_power_w"]) == (320, 900)
    assert created["contract_type"] == "high_voltage"
    assert current(client)["monthly_usage_kwh"] == 320


def test_patch_sets_one_input_and_keeps_the_rest(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make()
    register(client, has_cooling="yes", monthly_usage_kwh=320)
    r = patch(client, cooling_power_w=750)
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["monthly_usage_kwh"], body["cooling_power_w"]) == (320, 750)
    assert body["has_cooling"] == "yes" and body["contract_type"] is None


def test_explicit_null_returns_an_input_to_unknown(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make()
    register(client, monthly_usage_kwh=320, cooling_power_w=900, contract_type="low_voltage")
    r = patch(client, monthly_usage_kwh=None, contract_type=None)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["monthly_usage_kwh"] is None and body["contract_type"] is None
    assert body["cooling_power_w"] == 900
    # 다른 항목의 '모름'은 여전히 "unknown"으로만 받는다.
    assert patch(client, has_cooling=None).status_code == 422


@pytest.mark.parametrize(
    "body",
    [
        {"monthly_usage_kwh": 0},
        {"monthly_usage_kwh": -10},
        {"monthly_usage_kwh": 58000},  # 원 단위 금액을 kWh 칸에 넣은 실수
        {"cooling_power_w": 0},
        {"cooling_power_w": 50000},
        {"contract_type": "apartment"},
    ],
)
def test_impossible_inputs_are_rejected(harness, body):  # noqa: F811
    make, _, _ = harness
    client, _ = make()
    register(client)
    assert patch(client, **body).status_code == 422
    assert all(current(client)[key] is None for key in INPUTS)


def test_report_reflects_household_inputs(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make()
    register(client)
    assert client.get("/api/v1/report").json()["tariff_basis"] == "assumed"
    assert patch(client, monthly_usage_kwh=320).status_code == 200
    assert client.get("/api/v1/report").json()["tariff_basis"] == "partial"
    assert patch(client, cooling_power_w=900).status_code == 200
    assert client.get("/api/v1/report").json()["tariff_basis"] == "household"


def test_migration_0007_adds_nullable_columns(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'migrate.sqlite'}"
    monkeypatch.setenv("APP_MODE", "live")
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("SESSION_SECRET", "x" * 40)
    monkeypatch.setenv("ADMIN_DEMO_PASSWORD", "y" * 24)
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url)
    engine = create_engine(url)

    def columns():
        return {c["name"]: c for c in inspect(engine).get_columns("households")}

    command.upgrade(config, "0006")
    assert not set(INPUTS) & set(columns())
    command.upgrade(config, "head")
    assert all(columns()[name]["nullable"] is True for name in INPUTS)
    command.downgrade(config, "0006")
    assert not set(INPUTS) & set(columns())
    engine.dispose()
