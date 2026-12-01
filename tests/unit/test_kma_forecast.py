"""기상청 초단기예보 어댑터 (D-032). 외부 호출은 respx 로 막는다."""

import json
import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from app.context.builder import build_snapshot
from app.domain.enums import Mode, ProviderErrorType, Quality
from app.domain.env import ForecastHour, ForecastResult
from app.domain.regions import Region
from app.providers.fixtures import DemoAirProvider, DemoForecastProvider, DemoWeatherProvider
from app.providers.kma import BASE_URL, KST
from app.providers.kma_forecast import SOURCE, KmaForecastProvider, forecast_base_time
from app.rules.engine import load_rules
from pydantic import SecretStr

ROOT = Path(__file__).resolve().parents[2]
URL = BASE_URL + "/getUltraSrtFcst"
NOW = datetime(2021, 6, 28, 6, 50, tzinfo=KST)
REGION = Region(
    dong_code="4100000001",
    sido="경기도",
    sigungu="시험시",
    eupmyeondong="시험동",
    nx=55,
    ny=127,
    lon=127,
    lat=37,
)


@pytest.fixture
def payload():
    return json.loads((ROOT / "data/fixtures/kma/fcst.json").read_text(encoding="utf-8"))


@pytest.fixture
async def provider():
    # 시험용으로 만든 값이다. 실제 키가 아니다.
    instance = KmaForecastProvider(SecretStr(secrets.token_urlsafe(24)))
    yield instance
    await instance.aclose()


@pytest.mark.parametrize(
    ("instant", "base"),
    [
        ("2026-08-03T10:44:59+09:00", "20260803 0930"),  # 10:30 발표분은 10:45부터
        ("2026-08-03T10:45:00+09:00", "20260803 1030"),
        ("2026-08-03T11:14:00+09:00", "20260803 1030"),
        ("2026-08-03T00:10:00+09:00", "20260802 2330"),  # 날짜를 넘는다
        ("2026-08-03T00:45:00+09:00", "20260803 0030"),
        ("2026-08-03T01:45:00+00:00", "20260803 1030"),  # UTC 로 줘도 한국 시간 기준
    ],
)
def test_base_time_follows_the_guide(instant, base):
    assert forecast_base_time(datetime.fromisoformat(instant), 15).strftime("%Y%m%d %H%M") == base
    with pytest.raises(ValueError, match="timezone-aware"):
        forecast_base_time(datetime(2026, 8, 3, 10, 0), 15)


async def test_parses_hours_and_requests_the_documented_parameters(provider, payload, respx_mock):
    route = respx_mock.get(URL).respond(json=payload)
    result = await provider.get_forecast(REGION, NOW)
    assert result.error is None and result.quality == Quality.VALID
    assert (result.source, result.mode) == (SOURCE, Mode.LIVE)
    assert result.issued_at == datetime(2021, 6, 28, 6, 30, tzinfo=KST).astimezone(UTC)
    assert result.base_time_kst == "20210628 0630"
    assert len(result.hours) == 6
    first, third = result.hours[0], result.hours[2]
    assert first == ForecastHour(
        valid_at=datetime(2021, 6, 28, 7, 0, tzinfo=KST).astimezone(UTC),
        temp_c=24.0,
        humidity_pct=80.0,
        pty=0.0,
        wind_ms=1.2,
        sky=1.0,  # D-051: 하늘상태 코드도 읽는다
    )
    assert (third.temp_c, third.pty) == (27.0, 1.0)
    assert [h.valid_at for h in result.hours] == sorted(h.valid_at for h in result.hours)
    params = dict(route.calls.last.request.url.params)
    key = params.pop("serviceKey")
    assert key and params == {
        "pageNo": "1",
        "numOfRows": "1000",
        "dataType": "JSON",
        "base_date": "20210628",
        "base_time": "0630",
        "nx": "55",
        "ny": "127",
    }


async def test_second_read_is_served_from_cache_with_original_times(provider, payload, respx_mock):
    route = respx_mock.get(URL).respond(json=payload)
    first = await provider.get_forecast(REGION, NOW)
    second = await provider.get_forecast(REGION, NOW + timedelta(minutes=5))
    assert route.call_count == 1 and second.cache_hit is True
    assert (second.issued_at, second.fetched_at) == (first.issued_at, first.fetched_at)
    assert second.hours == first.hours


def _with(payload, **change):
    items = payload["response"]["body"]["items"]["item"]
    for item in items:
        if item["category"] == change["category"] and item["fcstTime"] == change["fcstTime"]:
            item["fcstValue"] = change["value"]
    return payload


@pytest.mark.parametrize("raw", ["", "-", "-999", "999", "abc", "150"])
async def test_missing_or_impossible_values_become_none_not_zero(
    provider, payload, respx_mock, raw
):
    respx_mock.get(URL).respond(json=_with(payload, category="REH", fcstTime="0700", value=raw))
    result = await provider.get_forecast(REGION, NOW)
    assert result.hours[0].humidity_pct is None  # 0 이나 그럴듯한 값으로 바꾸지 않는다
    assert result.hours[0].temp_c == 24.0


@pytest.mark.parametrize(
    ("response", "kind"),
    [
        (httpx.Response(500), ProviderErrorType.UPSTREAM_UNAVAILABLE),
        (httpx.Response(200, text="not json"), ProviderErrorType.PARSE_ERROR),
        (httpx.Response(200, json={"response": {"header": {"resultCode": "03"}}}), "no_data"),
        (
            httpx.Response(200, json={"response": {"header": {"resultCode": "22"}}}),
            "quota_exceeded",
        ),
        (
            httpx.Response(
                200,
                json={"response": {"header": {"resultCode": "00"}, "body": {"items": ""}}},
            ),
            ProviderErrorType.NO_DATA,
        ),
    ],
)
async def test_failures_are_missing_never_fabricated(provider, respx_mock, response, kind):
    respx_mock.get(URL).mock(return_value=response)
    result = await provider.get_forecast(REGION, NOW)
    assert result.quality == Quality.MISSING and result.hours == [] and result.issued_at is None
    assert result.error.error_type == kind


async def test_mixed_grid_or_duplicate_rows_are_rejected(provider, payload, respx_mock):
    payload["response"]["body"]["items"]["item"][0]["nx"] = 99
    respx_mock.get(URL).respond(json=payload)
    result = await provider.get_forecast(REGION, NOW)
    assert result.error.error_type == ProviderErrorType.PARSE_ERROR and result.hours == []


async def test_without_key_nothing_is_called(respx_mock):
    route = respx_mock.get(URL)
    provider = KmaForecastProvider(None)
    result = await provider.get_forecast(REGION, NOW)
    await provider.aclose()
    assert route.call_count == 0
    assert result.error.error_type == ProviderErrorType.NOT_CONFIGURED


async def test_key_never_appears_in_result_or_logs(payload, respx_mock, caplog):
    key = secrets.token_urlsafe(24)
    respx_mock.get(URL).respond(500)
    provider = KmaForecastProvider(SecretStr(key), max_retries=0)
    with caplog.at_level("DEBUG"):
        result = await provider.get_forecast(REGION, NOW)
    await provider.aclose()
    assert key not in result.model_dump_json() and key not in caplog.text


# ---------- 스냅샷 ----------

RULES = load_rules(ROOT / "config" / "rules_v0.yaml")
DEMO_NOW = datetime(2026, 8, 3, 3, 0, tzinfo=UTC)


class Fixed:
    def __init__(self, result=None, error=None):
        self.result, self.error = result, error

    async def get_forecast(self, region, now):
        if self.error:
            raise self.error
        return self.result


async def snapshot(forecast):
    return await build_snapshot(
        REGION,
        Mode.DEMO,
        DemoWeatherProvider("ventilate_ok"),
        DemoAirProvider("ventilate_ok"),
        RULES,
        DEMO_NOW,
        forecast,
    )


async def test_snapshot_carries_forecast_without_touching_data_status():
    with_forecast = await snapshot(DemoForecastProvider("ventilate_ok"))
    without = await snapshot(None)
    assert without.forecast is None
    assert (
        with_forecast.forecast.quality == Quality.VALID and len(with_forecast.forecast.hours) == 6
    )
    assert with_forecast.data_status == without.data_status
    assert with_forecast.values == without.values and with_forecast.errors == without.errors


async def test_old_forecast_is_stale_and_failure_is_missing():
    limit = timedelta(minutes=RULES.stale_after_min.kma_forecast)
    fresh = await DemoForecastProvider("ventilate_ok").get_forecast(REGION, DEMO_NOW)
    old = fresh.model_copy(update={"issued_at": DEMO_NOW - limit - timedelta(minutes=1)})
    edge = fresh.model_copy(update={"issued_at": DEMO_NOW - limit})
    assert (await snapshot(Fixed(old))).forecast.quality == Quality.STALE
    assert (await snapshot(Fixed(edge))).forecast.quality == Quality.VALID
    # 예외 문구(인증 정보가 섞일 수 있다)는 싣지 않고, 실황 쪽 오류 목록에도 넣지 않는다.
    broken = await snapshot(Fixed(error=RuntimeError("serviceKey=SECRET")))
    assert broken.forecast.quality == Quality.MISSING and broken.forecast.hours == []
    assert "SECRET" not in broken.model_dump_json() and broken.errors == []


async def test_live_snapshot_refuses_demo_forecast():
    demo = await DemoForecastProvider("ventilate_ok").get_forecast(REGION, DEMO_NOW)
    live_like = ForecastResult(**{**demo.model_dump(), "mode": Mode.LIVE})  # source 는 여전히 demo

    class Weather:
        async def get_current(self, region, now):
            return await DemoWeatherProvider("ventilate_ok").get_current(region, now)

    result = await build_snapshot(
        REGION,
        Mode.LIVE,
        Weather(),
        DemoAirProvider("ventilate_ok"),
        RULES,
        DEMO_NOW,
        Fixed(live_like),
    )
    assert result.forecast.quality == Quality.MISSING and result.forecast.hours == []


async def test_real_apihub_response_shape_parses(provider, respx_mock):
    """D-044: 팀원이 API허브로 받은 실제 응답(일부).

    쓰지 않는 항목(RN1 '강수없음', SKY, LGT, UUU, VVV)이
    섞여 있어도 쓰는 항목만 읽고, 응답의 발표 시각(요청 2230 → 응답 2200)을 그대로 쓴다."""
    real = json.loads(
        (ROOT / "data/fixtures/kma/fcst_apihub_20261116_partial.json").read_text(encoding="utf-8")
    )
    respx_mock.get(URL).respond(json=real)
    region = REGION.model_copy(update={"nx": 60, "ny": 121})
    result = await provider.get_forecast(region, datetime(2026, 11, 16, 22, 50, tzinfo=KST))
    assert result.error is None and result.quality == Quality.VALID
    assert result.issued_at == datetime(2026, 11, 16, 22, 0, tzinfo=KST).astimezone(UTC)
    assert len(result.hours) == 6
    assert [h.temp_c for h in result.hours] == [12.0, 12.0, 11.0, 11.0, 11.0, 11.0]
    assert [h.humidity_pct for h in result.hours] == [70.0, 70.0, 70.0, 75.0, 80.0, 80.0]
    assert all(h.pty == 0.0 for h in result.hours)
    assert all(h.wind_ms is None for h in result.hours)  # 잘린 응답이라 WSD가 없다
