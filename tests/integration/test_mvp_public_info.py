"""공공 정보 서비스 전환 (D-035~D-039). 외부 호출 없음.

- D-035 뽀송 캐시 폐지, 생활 카드 '했어요'는 실천 기록으로만 남긴다
- D-036 실내 데이터 혼합(온습도계 / 룸콘·에어컨 표시값 + 끈적함), 습도 없으면 창문 판단 보류
- D-037 제도 안내와 안전 안내 중 경기 기후보험 청구 안내
- D-038 우리 집 창 일조 (수원 장안구 건물 자료)
- D-039 생활 카드 알림
"""

from datetime import UTC, datetime, timedelta

import pytest
from app.db.models import IndoorObservation, LivingCardEvent, NotificationEvent
from app.domain.enums import EnvKey
from sqlalchemy import func, select
from test_living_home import Forecast, live
from test_push import push, subscribe, tick  # noqa: F401
from test_qa_fixes import WEATHER, harness, home, indoor, register  # noqa: F401

MORNING = datetime(2026, 8, 3, 0, 0, tzinfo=UTC)  # 09:00 KST
# 수원 장안구 정자2동 5층 건물 (경기기후플랫폼 건물 레이어, 높이 기록 있음)
PILOT_BUILDING = "TM_BLDG_INFO.1188650"


def done(client, code):
    return client.post(f"/api/v1/living-cards/{code}/done")


def count(client, model):
    with client.app.state.session_factory() as db:
        return db.scalar(select(func.count()).select_from(model))


@pytest.fixture
def client_now(harness):  # noqa: F811
    client, now = live(harness, Forecast())
    now[0] = MORNING
    register(client)
    return client, now


# ---------- D-035 포인트 없음, 생활 카드 '했어요' 기록 ----------


def test_no_points_anywhere(client_now):
    client, _ = client_now
    indoor(client, 27.0)
    body = home(client)
    assert "points" not in body
    rec = body["recommendation"]["recommendation_id"]
    r = client.post(
        f"/api/v1/recommendations/{rec}/actions",
        json={"response": "done", "idempotency_key": f"{rec}:done"},
    )
    assert r.status_code == 201 and "points_awarded" not in r.json()
    assert client.get("/api/v1/points").status_code == 404


def test_living_card_done_is_recorded_once_per_day(client_now):
    client, now = client_now
    (card,) = home(client)["living_cards"]
    assert (card["code"], card["respondable"], card["done_today"]) == ("LAUNDRY_OK", True, False)
    first = done(client, "LAUNDRY_OK")
    assert first.status_code == 200
    assert first.json() == {"code": "LAUNDRY_OK", "already_done": False}
    assert done(client, "LAUNDRY_OK").json() == {"code": "LAUNDRY_OK", "already_done": True}
    assert count(client, LivingCardEvent) == 1
    assert home(client)["living_cards"][0]["done_today"] is True
    now[0] += timedelta(days=1)
    assert home(client)["living_cards"][0]["done_today"] is False
    assert done(client, "LAUNDRY_OK").json()["already_done"] is False
    assert count(client, LivingCardEvent) == 2


def test_cannot_record_a_card_that_is_not_showing(client_now):
    client, _ = client_now
    assert done(client, "CONDENSATION_VENT").status_code == 409
    assert done(client, "NOT_A_CARD").status_code == 422
    other = type(client)(client.app)
    assert other.post("/api/v1/living-cards/LAUNDRY_OK/done").status_code == 401
    assert count(client, LivingCardEvent) == 0


def test_alert_style_cards_are_not_respondable(harness):  # noqa: F811
    client, now = live(harness, Forecast(temp_c=27.0))
    now[0] = datetime(2026, 8, 3, 12, 0, tzinfo=UTC)  # 21:00 KST
    register(client, has_cooling="no")
    cards = {c["code"]: c for c in home(client)["living_cards"]}
    assert cards["NIGHT_TROPICAL"]["respondable"] is False
    assert done(client, "NIGHT_TROPICAL").status_code == 409


# ---------- D-036 실내 데이터 혼합 ----------


def post_indoor(client, **body):
    r = client.post("/api/v1/indoor-observations", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_display_reading_holds_the_window_decision(client_now):
    client, _ = client_now
    created = post_indoor(client, temperature_c=27.0, method="display", stickiness="sticky")
    assert created["source"] == "display" and created["stickiness"] == "sticky"
    assert created["humidity_pct"] is None
    body = home(client)
    assert body["indoor"]["source"] == "display" and body["indoor"]["stickiness"] == "sticky"
    rec = body["recommendation"]
    assert rec["action_code"] != "VENTILATE"  # 바깥 17℃여도 습도를 모르면 열라고 하지 않는다
    assert "INDOOR_HUMIDITY_UNKNOWN" in rec["reason_codes"]
    with client.app.state.session_factory() as db:
        assert db.scalar(select(IndoorObservation.stickiness)) == "sticky"


def test_thermometer_with_humidity_still_ventilates(client_now):
    client, _ = client_now
    created = post_indoor(client, temperature_c=27.0, humidity_pct=60.0, stickiness="ok")
    assert created["source"] == "manual"
    assert home(client)["recommendation"]["action_code"] == "VENTILATE"


def test_display_reading_is_named_in_card_basis(harness):  # noqa: F811
    client, now = live(harness, Forecast())
    now[0] = datetime(2026, 8, 3, 12, 0, tzinfo=UTC)  # 21:00 KST
    register(client)
    post_indoor(client, temperature_c=27.0, method="display")
    cards = {c["code"]: c for c in home(client)["living_cards"]}
    basis = cards["NIGHT_VENT_LATER"]["basis"]
    assert "룸콘·에어컨 표시를 보고 입력한 집 안 온도" in basis
    assert not any(b.startswith("직접 입력한") for b in basis)


def test_indoor_rejects_unknown_method_and_stickiness(client_now):
    client, _ = client_now
    for body in (
        {"temperature_c": 27.0, "method": "guess"},
        {"temperature_c": 27.0, "stickiness": "wet"},
    ):
        assert client.post("/api/v1/indoor-observations", json=body).status_code == 422


# ---------- D-037 제도 안내 ----------


def benefits(client):
    r = client.get("/api/v1/benefits")
    assert r.status_code == 200, r.text
    return r.json()


def test_benefits_hide_electricity_items_until_answered(client_now):
    client, _ = client_now
    body = benefits(client)
    codes = [item["code"] for item in body["items"]]
    assert "GG_CLIMATE_INSURANCE" in codes and "ENERGY_EFFICIENCY_UPGRADE" in codes
    assert "CARBON_NEUTRAL_POINT" not in codes and "KEPCO_ENERGY_CASHBACK" not in codes
    assert body["hidden_for_unanswered"] is True
    assert body["lead"].startswith("시온은 지원 대상인지 판단하지 않아요")
    patch = client.patch("/api/v1/households/current", json={"pays_electricity_separately": "yes"})
    assert patch.status_code == 200
    body = benefits(client)
    codes = [item["code"] for item in body["items"]]
    assert "CARBON_NEUTRAL_POINT" in codes and "KEPCO_ENERGY_CASHBACK" in codes
    assert body["hidden_for_unanswered"] is False
    client.patch("/api/v1/households/current", json={"pays_electricity_separately": "no"})
    assert benefits(client)["hidden_for_unanswered"] is False


def test_expired_benefits_are_taken_down(client_now):
    from app.benefits import visible_items

    client, _ = client_now
    later = datetime(2027, 1, 2, 0, 0, tzinfo=UTC)  # 세션 기한보다 멀어 함수로 직접 본다
    items = visible_items(client.app.state.benefits_config, "yes", later)
    codes = [item.code for item in items]
    # 2026년 하반기 한시 기준·2026년도 신청 기간이 끝난 항목은 내려간다
    assert "KEPCO_ENERGY_CASHBACK" not in codes and "ENERGY_VOUCHER" not in codes
    assert "GG_CLIMATE_INSURANCE" in codes


def test_safety_notice_only_during_safety_guidance(client_now, monkeypatch):
    client, now = client_now
    indoor(client, 27.0)
    assert home(client)["safety_benefit"] is None
    monkeypatch.setitem(WEATHER, EnvKey.TEMP_C, 31.0)
    now[0] += timedelta(minutes=1)
    indoor(client, 31.0)  # [4단계] 안전 가드레일
    body = home(client)
    assert "HEAT_RISK_GUARDRAIL" in body["recommendation"]["reason_codes"]
    notice = body["safety_benefit"]
    assert notice["code"] == "GG_CLIMATE_INSURANCE"
    assert "기후보험" in notice["safety_notice"] and notice["links"]


def test_benefits_need_a_session(client_now):
    client, _ = client_now
    assert type(client)(client.app).get("/api/v1/benefits").status_code == 401


# ---------- 가입 문항 (D-037·D-038) ----------


def test_household_inputs_accept_null_and_validate(client_now):
    client, _ = client_now
    body = client.get("/api/v1/households/current").json()
    assert (body["pays_electricity_separately"], body["floor"]) == (None, None)
    assert (body["window_direction"], body["building_id"]) == (None, None)
    ok = client.patch(
        "/api/v1/households/current",
        json={"floor": 0, "window_direction": "S", "building_id": PILOT_BUILDING},
    )
    assert ok.status_code == 200, ok.text
    assert (ok.json()["floor"], ok.json()["window_direction"]) == (0, "S")
    for bad in ({"floor": -1}, {"window_direction": "UP"}, {"building_id": "no-such-building"}):
        assert client.patch("/api/v1/households/current", json=bad).status_code == 422
    reset = client.patch("/api/v1/households/current", json={"floor": None, "building_id": None})
    assert (reset.json()["floor"], reset.json()["building_id"]) == (None, None)


# ---------- D-038 우리 집 창 일조 ----------


def test_building_search_without_location(client_now):
    """D-060: 위치를 보내지 않고 동과 건물 이름으로 찾는다."""
    client, _ = client_now
    dongs = client.get("/api/v1/buildings/dongs").json()
    assert dongs["pilot_area"] == "수원시 장안구" and "정자2동" in dongs["dongs"]
    found = client.get("/api/v1/buildings/search", params={"dong": "정자2동", "q": "대진"}).json()
    assert PILOT_BUILDING in [item["building_id"] for item in found["items"]]
    assert all(item["dong"] == "정자2동" for item in found["items"])
    other_dong = client.get("/api/v1/buildings/search", params={"dong": "연무동", "q": "대진맨션"})
    assert PILOT_BUILDING not in [item["building_id"] for item in other_dong.json()["items"]]
    assert (
        client.get("/api/v1/buildings/search", params={"dong": "정자2동", "q": "대"}).status_code
        == 422
    )
    nothing = client.get(
        "/api/v1/buildings/search", params={"dong": "정자2동", "q": "없는건물이름"}
    )
    assert nothing.json()["items"] == []


def test_building_lookup_returns_the_building_under_the_point(client_now):
    client, _ = client_now
    building = client.app.state.building_index.get(PILOT_BUILDING)
    lon, lat = building.centroid
    r = client.post("/api/v1/buildings/lookup", json={"lat": lat, "lon": lon})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["pilot_area"] == "수원시 장안구"
    assert body["items"][0]["building_id"] == PILOT_BUILDING
    assert body["items"][0]["floors"] == 5
    far = client.post("/api/v1/buildings/lookup", json={"lat": 35.1, "lon": 129.0})
    assert far.status_code == 200 and far.json()["items"] == []


def test_sunlight_asks_for_what_is_missing_then_computes(client_now):
    client, _ = client_now
    first = client.get("/api/v1/sunlight").json()
    assert first["status"] == "needs_input"
    assert first["missing"] == ["building", "floor", "window_direction"]
    client.patch(
        "/api/v1/households/current",
        json={"building_id": PILOT_BUILDING, "floor": 5, "window_direction": "S"},
    )
    body = client.get("/api/v1/sunlight").json()
    assert body["status"] == "ready" and body["missing"] == []
    assert [d["label"] for d in body["days"]] == ["동지", "하지"]
    winter, summer = body["days"]
    assert winter["day"] == "2026-12-21" and summer["day"] == "2027-06-21"
    for day in body["days"]:
        assert 0 <= day["sunny_min"] <= day["facing_min"]
        assert (
            sum(
                (datetime.fromisoformat(i["end"]) - datetime.fromisoformat(i["start"])).seconds
                // 60
                for i in day["intervals"]
            )
            == day["sunny_min"]
        )
    # 남향 창은 겨울에 해가 더 오래 창 앞에 있다 (해가 낮고 남쪽으로 돈다)
    assert winter["facing_min"] > 0
    # D-047: 실제 벽 방향을 쓰고(남 ±45° 안), 가림 없는 창 대비 비율을 준다.
    assert body["window_azimuth_deg"] is not None
    assert abs((body["window_azimuth_deg"] - 180 + 180) % 360 - 180) <= 45
    for day in body["days"]:
        known = day["facing_min"] - day["uncertain_min"]
        expected = round(day["sunny_min"] / known * 100) if known > 0 else None
        assert day["open_ratio_pct"] == expected


def test_sunlight_off_without_building_data(harness, monkeypatch):  # noqa: F811
    client, now = live(harness, Forecast())
    now[0] = MORNING
    register(client)
    monkeypatch.setattr(client.app.state, "building_index", None)
    assert client.get("/api/v1/sunlight").json()["status"] == "not_available"
    assert (
        client.post("/api/v1/buildings/lookup", json={"lat": 37.3, "lon": 127.0}).status_code == 404
    )


# ---------- D-039 생활 카드 알림 ----------
# D-062: 지금 설정은 생활 카드 알림을 보내지 않는다(화면에 켜고 끄는 곳이 없다).
# 기능은 남아 있으므로, 목록을 되살렸을 때의 동작을 설정을 바꿔 넣어 확인한다.

LIVING_PUSH = [
    "NIGHT_TROPICAL",
    "NIGHT_SETPOINT",
    "LAUNDRY_OK",
    "LAUNDRY_HOLD",
    "CONDENSATION_VENT",
]


def enable_living_push(client):
    state = client.app.state
    state.notify_config = state.notify_config.model_copy(update={"living_push_cards": LIVING_PUSH})


def test_living_cards_are_not_pushed_by_default(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    assert client.app.state.notify_config.living_push_cards == []
    client.app.state.forecast_provider = Forecast()
    client.app.state.live_forecast = lambda: client.app.state.forecast_provider
    now[0] = MORNING
    register(client)
    subscribe(client)
    assert tick(client, secret)["sent"] == 0 and sender.sent == []
    # 홈 화면의 카드 자체는 그대로 나온다.
    assert any(c["code"] == "LAUNDRY_OK" for c in home(client)["living_cards"])


def test_living_card_is_pushed_once_a_day(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    enable_living_push(client)
    client.app.state.forecast_provider = Forecast()
    client.app.state.live_forecast = lambda: client.app.state.forecast_provider
    now[0] = MORNING
    register(client)
    subscribe(client)
    first = tick(client, secret)
    assert first["outcomes"] == {"living": 1} and first["sent"] == 1
    ((_, payload),) = sender.sent
    assert payload["tag"] == "onjip-living-LAUNDRY_OK" and payload["url"] == "/home"
    assert "recommendation_id" not in payload
    for _ in range(2):  # 같은 날 같은 카드는 다시 보내지 않는다
        now[0] += timedelta(minutes=15)
        assert tick(client, secret)["sent"] == 0
    assert len(sender.sent) == 1
    with client.app.state.session_factory() as db:
        (event,) = db.scalars(select(NotificationEvent).where(NotificationEvent.kind == "living"))
        assert (event.action_code, event.recommendation_id) == ("LAUNDRY_OK", None)
    now[0] += timedelta(days=1)
    assert tick(client, secret)["outcomes"] == {"living": 1}


def test_living_push_respects_quiet_hours(push):  # noqa: F811
    make, now, sender, secret = push
    client = make()
    enable_living_push(client)
    client.app.state.forecast_provider = Forecast(temp_c=27.0)
    client.app.state.live_forecast = lambda: client.app.state.forecast_provider
    now[0] = datetime(2026, 8, 3, 14, 0, tzinfo=UTC)  # 23:00 KST, 열대야 카드가 나가는 시간
    register(client, has_cooling="no")
    subscribe(client)
    assert tick(client, secret)["outcomes"] == {"living_quiet_hours": 1}
    assert sender.sent == []


# ---------- D-043 담당자 요약의 생활 카드 '했어요' ----------


def test_admin_summary_counts_living_card_done(client_now, harness):  # noqa: F811
    from test_qa_fixes import admin

    client, now = client_now
    _, _, password = harness
    assert done(client, "LAUNDRY_OK").status_code == 200
    assert done(client, "LAUNDRY_OK").json()["already_done"] is True  # 하루 한 번만 센다
    admin(client, password)
    body = client.get("/api/v1/admin/summary").json()
    assert body["today"]["living_done_count"] == 1
    assert body["today"]["living_done_by_card"]["LAUNDRY_OK"] == 1
    assert body["today"]["living_done_by_card"]["DEHUMIDIFY"] == 0
    assert body["living_done_count"] == 1
    now[0] += timedelta(days=1)  # 한국 날짜가 바뀌면 오늘 값은 0, 누적은 그대로
    admin(client, password)  # 담당자 세션은 하루가 지나면 끝난다
    body = client.get("/api/v1/admin/summary").json()
    assert body["today"]["living_done_count"] == 0 and body["living_done_count"] == 1


# ---------- D-048 계절별 환기 시작 온도 ----------


def test_home_shows_comfort_band_and_keeps_it_in_the_snapshot(harness):  # noqa: F811
    from datetime import date as _date

    from app.db.models import EnvironmentSnapshotRow, RecommendationRow

    make, now, _ = harness
    client, app = make()
    today = now[0].date()
    week = [6.3, 8.5, 9.3, 11.9, 11.0, 11.8, 12.1]  # 팀 문서의 7일 → 평균 10.13℃
    means = {_date.fromordinal(today.toordinal() - 7 + i): v for i, v in enumerate(week)}

    class FakeAsos:
        calls = 0

        async def daily_means(self, station, last_day, days):
            FakeAsos.calls += 1
            return means, now[0]

    app.state.asos_provider = FakeAsos()
    register(client)  # 행궁동(수원시팔달구) → ASOS 119
    first = home(client)
    band = first["comfort_band"]
    assert band["mean_c"] == 10.1 and band["station"] == 119
    assert (band["lower_c"], band["upper_c"]) == (17.4, 24.4)
    assert band["ventilate_start_c"] == 24.4 and band["adaptive_used"] is True
    assert "outdoor_mean_7d_c" not in first["outdoor"]["values"]  # 바깥 값 목록에는 넣지 않는다
    with app.state.session_factory() as db:
        rec = db.get(RecommendationRow, first["recommendation"]["recommendation_id"])
        stored = db.get(EnvironmentSnapshotRow, rec.snapshot_id).values_json
        assert stored["outdoor_mean_7d_c"]["value"] == 10.13
    # 같은 자료로 다시 열면 같은 권고를 다시 쓴다(평균기온을 비교에 넣어도 흔들리지 않는다).
    assert (
        home(client)["recommendation"]["recommendation_id"]
        == first["recommendation"]["recommendation_id"]
    )


def test_without_apihub_key_there_is_no_band(client_now):
    client, _ = client_now
    assert home(client)["comfort_band"] is None
