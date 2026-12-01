"""생활 카드 시연 장면 (D-041). 시연하는 실제 시각과 무관하게 같은 카드가 나와야 한다."""

from datetime import UTC, datetime

import pytest
from app.domain.enums import DemoScenario
from app.providers.fixtures import get_scenario, list_scenarios
from test_qa_fixes import harness, home  # noqa: F401

SCENES = {
    "laundry_ok": ["LAUNDRY_OK"],
    "laundry_rain": ["LAUNDRY_HOLD"],
    "tropical_night": ["NIGHT_TROPICAL"],  # 냉방기 모름
    "night_vent_later": ["NIGHT_VENT_LATER"],
    "humid_day": ["LAUNDRY_HOLD", "DEHUMIDIFY"],
    "winter_condensation": ["CONDENSATION_VENT"],
}
# 한국 시각 03시 · 11시 · 15시 · 22시에 시연해도 결과가 같아야 한다.
CLOCKS = [datetime(2026, 11, 9, h, 20, tzinfo=UTC) for h in (18, 2, 6, 13)]


def select(client, scenario, **profile):
    assert (
        client.post("/api/v1/households", json={"dong_code": "4111574000", **profile}).status_code
        == 201
    )
    r = client.put("/api/v1/demo/scenario", json={"scenario": scenario})
    assert r.status_code == 200, r.text
    return home(client)


@pytest.mark.parametrize("clock", CLOCKS)
@pytest.mark.parametrize(("scenario", "expected"), SCENES.items())
def test_scene_shows_its_cards_at_any_real_time(harness, scenario, expected, clock):  # noqa: F811
    make, now, _ = harness
    now[0] = clock
    client, _ = make("demo")
    body = select(client, scenario)
    assert [c["code"] for c in body["living_cards"]] == expected
    assert body["demo_scenario"] == scenario and body["mode"] == "demo"
    # 생활 장면은 4단계로는 할 일이 없는 날이다. 안전 안내도 아니다.
    assert body["recommendation"]["action_code"] in ("KEEP_SETTING", "CHECK_COMFORT")
    assert "points" not in body  # D-035


def test_tropical_night_with_cooling_shows_setpoint(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    body = select(client, "tropical_night", has_cooling="yes")
    (card,) = body["living_cards"]
    assert card["code"] == "NIGHT_SETPOINT" and card["respondable"] is True
    assert card["basis"][0].startswith("시연 예보")


def test_scene_basis_never_claims_real_sources(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    body = select(client, "humid_day")
    basis = [line for card in body["living_cards"] for line in card["basis"]]
    assert basis and not any(
        word in line for line in basis for word in ("기상청", "에어코리아", "직접 입력")
    )
    assert "시연 바깥 기온·습도" in basis


def test_winter_scene_has_no_heating_advice_and_no_laundry_ok(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    body = select(client, "winter_condensation")
    text = " ".join(c["title"] + c["message"] for c in body["living_cards"])
    assert "난방" not in text and body["recommendation"]["action_code"] != "USE_HEATING"
    # 결로 위험이 있는 날에는 '빨래 널기 좋은 날'이라고 하지 않는다.
    assert "LAUNDRY_OK" not in [c["code"] for c in body["living_cards"]]
    assert body["indoor"]["humidity_pct"] == 60.0 and body["indoor"]["source"] == "demo"


def test_living_card_done_works_in_a_scene(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    select(client, "humid_day")
    r = client.post("/api/v1/living-cards/DEHUMIDIFY/done")
    assert r.status_code == 200
    assert r.json() == {"code": "DEHUMIDIFY", "already_done": False}  # 기록만, 포인트 없음(D-035)
    assert client.post("/api/v1/living-cards/LAUNDRY_OK/done").status_code == 409


def test_scenario_list_covers_every_enum_value_with_text(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    assert client.post("/api/v1/households", json={"dong_code": "4111574000"}).status_code == 201
    items = client.get("/api/v1/demo/scenarios").json()["items"]
    assert [i["id"] for i in items] == [s.value for s in DemoScenario]
    # D-046: shelter_needed 제외, D-055: estimate_night 추가
    assert len(items) == len(list_scenarios()) == 16
    assert all(i["label"] and i["description"] for i in items)
    assert sum(i["label"].startswith("생활: ") for i in items) == 6


def test_original_scenarios_keep_their_inputs():
    """새 장면을 더하면서 기존 4단계 시연의 입력이 바뀌지 않았는지."""
    assert get_scenario("ventilate_ok").indoor_temp_c == 28.0
    assert get_scenario("block_heat").indoor_temp_c == 27.0
    assert get_scenario("no_indoor").indoor_temp_c is None
    # D-036: 환기 시연만 온습도계 가구(집 안 습도 65%)로 보여 준다.
    assert get_scenario("ventilate_ok").indoor_humidity_pct == 65.0
    for s in list(DemoScenario)[:9]:  # 4단계 시연 장면 (D-046으로 shelter_needed 제외)
        scene = get_scenario(s)
        assert scene.living_hour_kst is None
        if s != DemoScenario.VENTILATE_OK:
            assert scene.indoor_humidity_pct is None
