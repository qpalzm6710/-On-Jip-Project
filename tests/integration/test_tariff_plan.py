"""D-053: 검침일·복지할인·지난달 요금·목표 금액 입력과 목표 환산. 외부 호출 없음."""

from datetime import UTC, datetime

from test_qa_fixes import harness, register  # noqa: F401

AUGUST = datetime(2026, 8, 20, 3, 0, tzinfo=UTC)
JULY_EDGE = datetime(2026, 7, 5, 3, 0, tzinfo=UTC)


def plan(client):
    r = client.get("/api/v1/tariff/plan")
    assert r.status_code == 200, r.text
    return r.json()


def patch(client, **body):
    r = client.patch("/api/v1/households/current", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def test_nothing_entered_gives_only_the_basis(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("live")
    now[0] = AUGUST
    register(client)
    body = plan(client)
    assert (body["period_start"], body["period_end"]) == ("2026-08-01", "2026-08-31")
    assert body["period_basis"] == "calendar_month" and body["prorated"] is False
    assert (body["contract_type"], body["contract_basis"]) == ("low_voltage", "assumed")
    assert body["discount_won"] == 0 and body["tariff_effective_from"] == "2026-06-01"
    for key in ("last_usage_kwh", "budget_won", "budget_kwh", "delta_kwh", "delta_cooling_hours"):
        assert body[key] is None, key  # 입력하지 않은 값으로 숫자를 만들지 않는다


def test_inputs_are_saved_validated_and_resettable(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("live")
    register(client)
    body = patch(
        client,
        meter_reading_day=15,
        bill_discount_won=16000,
        last_bill_won=45000,
        monthly_budget_won=40000,
    )
    assert (body["meter_reading_day"], body["bill_discount_won"]) == (15, 16000)
    assert (body["last_bill_won"], body["monthly_budget_won"]) == (45000, 40000)
    for bad in (
        {"meter_reading_day": 0},
        {"meter_reading_day": 32},
        {"bill_discount_won": -1},
        {"last_bill_won": 0},
        {"monthly_budget_won": 10_000_001},
    ):
        assert client.patch("/api/v1/households/current", json=bad).status_code == 422, bad
    body = patch(client, meter_reading_day=None, bill_discount_won=None, monthly_budget_won=None)
    assert (body["meter_reading_day"], body["bill_discount_won"]) == (None, None)
    assert body["monthly_budget_won"] is None and body["last_bill_won"] == 45000


def test_budget_becomes_usage_and_cooling_hours(harness):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    now[0] = AUGUST
    register(client)
    tariff = app.state.report_config.kepco
    last_bill = tariff.bill(300, month=7, contract="low_voltage")
    budget = tariff.bill(350, month=8, contract="low_voltage")
    patch(client, last_bill_won=last_bill, monthly_budget_won=budget)
    body = plan(client)
    assert body["last_usage_basis"] == "from_bill"
    assert 300 <= body["last_usage_kwh"] < 300.5  # 지난달 요금에서 거꾸로 구한 사용량
    assert 350 <= body["budget_kwh"] < 350.5
    assert 49.5 <= body["delta_kwh"] <= 50.5
    assert body["delta_cooling_hours"] is None  # 소비전력을 모르면 시간으로 바꾸지 않는다
    patch(client, cooling_power_w=500)
    body = plan(client)
    assert 99 <= body["delta_cooling_hours"] <= 101  # 50kWh ÷ 0.5kW
    assert 3.1 <= body["delta_cooling_hours_per_day"] <= 3.3  # 31일
    patch(client, monthly_usage_kwh=320)  # 직접 입력한 사용량이 지난달 요금보다 먼저다
    body = plan(client)
    assert (body["last_usage_kwh"], body["last_usage_basis"]) == (320, "entered_kwh")


def test_tighter_budget_gives_negative_delta(harness):  # noqa: F811
    make, now, _ = harness
    client, app = make("live")
    now[0] = AUGUST
    register(client)
    tariff = app.state.report_config.kepco
    patch(
        client,
        monthly_usage_kwh=350,
        cooling_power_w=700,
        monthly_budget_won=tariff.bill(300, month=8, contract="low_voltage"),
    )
    body = plan(client)
    assert body["delta_kwh"] < 0 and body["delta_cooling_hours"] < 0


def test_budget_below_the_base_fee(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("live")
    now[0] = AUGUST
    register(client)
    patch(client, monthly_budget_won=500)
    body = plan(client)
    assert body["budget_too_low"] is True and body["budget_kwh"] is None


def test_meter_day_moves_the_period_and_prorates(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("live")
    now[0] = JULY_EDGE  # 7월 5일 정오(한국 시간)
    register(client)
    patch(client, meter_reading_day=15, monthly_budget_won=45000)
    body = plan(client)
    assert (body["period_start"], body["period_end"]) == ("2026-06-15", "2026-07-14")
    assert body["period_basis"] == "meter_day" and body["prorated"] is True
    prorated_kwh = body["budget_kwh"]
    patch(client, meter_reading_day=None)
    whole_month = plan(client)
    assert whole_month["prorated"] is False
    assert whole_month["budget_kwh"] > prorated_kwh  # 7월 한 달은 하계 구간이라 더 쓸 수 있다


def test_discount_and_contract_change_the_result(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("live")
    now[0] = AUGUST
    register(client)
    patch(client, monthly_budget_won=50000)
    base = plan(client)["budget_kwh"]
    patch(client, bill_discount_won=16000)
    assert plan(client)["budget_kwh"] > base
    patch(client, bill_discount_won=None, contract_type="high_voltage")
    body = plan(client)
    assert body["budget_kwh"] > base and body["contract_basis"] == "household"


def test_requires_household_session(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("live")
    assert client.get("/api/v1/tariff/plan").status_code == 401
