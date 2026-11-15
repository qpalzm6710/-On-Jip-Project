"""홈 응답의 초단기예보 (D-032). 외부 호출 없음."""

from datetime import timedelta

from app.db.models import ProviderCallLog
from sqlalchemy import func, select
from test_qa_fixes import harness, home, register  # noqa: F401


def test_demo_home_shows_only_future_hours_labelled_as_demo(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("demo")
    register(client)
    now[0] += timedelta(minutes=20)  # 04:20 → 05시부터 6시간
    forecast = home(client)["outdoor"]["forecast"]
    assert (forecast["source"], forecast["mode"], forecast["quality"]) == ("demo", "demo", "valid")
    assert len(forecast["hours"]) == 6
    assert forecast["hours"][0]["valid_at"] == "2026-10-26T05:00:00Z"
    now[0] += timedelta(hours=2, minutes=50)  # 07:10 → 발표 07:00, 08시부터
    later = home(client)["outdoor"]["forecast"]
    assert later["hours"][0]["valid_at"] == "2026-10-26T08:00:00Z"
    assert later["issued_at"] == "2026-10-26T07:00:00Z"


def test_forecast_does_not_create_new_recommendations_by_itself(harness):  # noqa: F811
    make, now, _ = harness
    client, _ = make("demo")
    register(client)
    first = home(client)["recommendation"]["recommendation_id"]
    now[0] += timedelta(minutes=10)
    assert home(client)["recommendation"]["recommendation_id"] == first


def test_live_with_injected_weather_never_calls_the_real_forecast(harness):  # noqa: F811
    make, _, _ = harness
    client, app = make("live")
    register(client)
    body = home(client)
    assert body["outdoor"]["forecast"] is None
    assert app.state.forecast_provider is None
    with app.state.session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ProviderCallLog)) == 0


def test_region_unknown_has_no_forecast(harness):  # noqa: F811
    make, _, _ = harness
    client, _ = make("demo")
    assert client.post("/api/v1/households", json={"dong_code": None}).status_code == 201
    assert home(client)["outdoor"]["forecast"] is None
