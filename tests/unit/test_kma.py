import asyncio
import json
import logging
import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import quote

import httpx
import pytest
from app.domain.enums import WEATHER_KEYS, EnvKey, Mode, ProviderErrorType, Quality
from app.domain.regions import Region
from app.providers.kma import BASE_URL, KST, KmaWeatherProvider, _base_time
from pydantic import SecretStr

FIXTURES = Path(__file__).resolve().parents[2] / "data/fixtures/kma"
NOW = datetime(2021, 6, 28, 6, 15, tzinfo=KST)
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
    return json.loads((FIXTURES / "ncst.json").read_text(encoding="utf-8"))


@pytest.fixture
def fake_key(monkeypatch):
    # Generated mock credential, never an actual API key or a committed key fixture.
    monkeypatch.setenv("KMA_SERVICE_KEY", secrets.token_urlsafe(24))
    import os

    return SecretStr(os.environ["KMA_SERVICE_KEY"])


@pytest.fixture
async def provider(fake_key):
    instance = KmaWeatherProvider(fake_key)
    yield instance
    await instance.aclose()


@pytest.mark.parametrize(
    ("instant", "date", "hour"),
    [
        ("2026-10-26T08:59:59+09:00", "20261026", "0800"),
        ("2026-10-26T09:00:00+09:00", "20261026", "0800"),
        ("2026-10-26T09:09:59+09:00", "20261026", "0800"),
        ("2026-10-26T09:10:00+09:00", "20261026", "0900"),
        ("2026-10-26T00:05:00+09:00", "20261025", "2300"),
        ("2026-01-01T00:05:00+09:00", "20251231", "2300"),
        ("2024-03-01T00:05:00+09:00", "20240229", "2300"),
        ("2025-03-01T00:05:00+09:00", "20250228", "2300"),
        ("2026-05-01T00:05:00+09:00", "20260430", "2300"),
        ("2026-10-31T23:59:00+09:00", "20261031", "2300"),
        ("2026-10-26T00:10:00+00:00", "20261026", "0900"),
    ],
)
def test_base_boundaries(instant, date, hour):
    assert _base_time(datetime.fromisoformat(instant), 10) == (date, hour)


def test_custom_delay_and_naive_rejection():
    assert _base_time(NOW, 20) == ("20210628", "0500")
    with pytest.raises(ValueError, match="timezone-aware"):
        _base_time(NOW.replace(tzinfo=None), 10)


async def test_parse_cache_and_request(provider, fake_key, payload, respx_mock):
    route = respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(json=payload)
    before = datetime.now(UTC)
    first = await provider.get_current(REGION, NOW)
    second = await provider.get_current(REGION.model_copy(update={"dong_code": "4199999999"}), NOW)
    assert route.call_count == 1
    params = route.calls[0].request.url.params
    assert params["serviceKey"] == fake_key.get_secret_value()
    assert dict(params) == {
        "serviceKey": fake_key.get_secret_value(),
        "pageNo": "1",
        "numOfRows": "1000",
        "dataType": "JSON",
        "base_date": "20210628",
        "base_time": "0600",
        "nx": "55",
        "ny": "127",
    }
    assert first.error is None and not first.cache_hit and second.cache_hit
    assert set(first.values) == set(WEATHER_KEYS)
    assert [v.value for v in first.values.values()] == [21.5, 65, 0, 1.2]
    assert [v.unit for v in first.values.values()] == ["℃", "%", "code", "m/s"]
    for key, value in first.values.items():
        assert value.quality == Quality.VALID and value.mode == Mode.LIVE
        assert value.source == "kma.getUltraSrtNcst"
        assert value.observed_at == datetime(2021, 6, 27, 21, tzinfo=UTC)
        assert before <= value.fetched_at <= datetime.now(UTC)
        assert second.values[key] == value
    first.values.clear()
    assert len((await provider.get_current(REGION, NOW)).values) == 4


async def test_missing_category(provider, payload, respx_mock):
    payload["response"]["body"]["items"]["item"].pop(1)
    respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(json=payload)
    result = await provider.get_current(REGION, NOW)
    assert result.error is None
    assert result.values[EnvKey.HUMIDITY_PCT].quality == Quality.MISSING
    assert result.values[EnvKey.HUMIDITY_PCT].value is None
    assert result.values[EnvKey.TEMP_C].value == 21.5
    assert sum(v.quality == Quality.VALID for v in result.values.values()) == 3


@pytest.mark.parametrize("raw", [None, "", " ", "-", "900", "-900", "999", "NaN", "inf"])
async def test_missing_values(provider, payload, respx_mock, raw):
    payload["response"]["body"]["items"]["item"][0]["obsrValue"] = raw
    respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(json=payload)
    result = await provider.get_current(REGION, NOW)
    assert result.values[EnvKey.TEMP_C].quality == Quality.MISSING
    assert result.values[EnvKey.TEMP_C].value is None
    assert result.values[EnvKey.WIND_MS].value == 1.2


@pytest.mark.parametrize(
    ("index", "raw"), [(0, -274), (1, 101), (1, -1), (2, 8), (2, 1.5), (3, -1)]
)
async def test_suspect(provider, payload, respx_mock, index, raw):
    item = payload["response"]["body"]["items"]["item"][index]
    item["obsrValue"] = raw
    respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(json=payload)
    result = await provider.get_current(REGION, NOW)
    value = result.values[WEATHER_KEYS[index]]
    assert value.quality == Quality.SUSPECT and value.note and value.value == raw


@pytest.mark.parametrize("code", range(8))
async def test_pty_codes(provider, payload, respx_mock, code):
    payload["response"]["body"]["items"]["item"][2]["obsrValue"] = code
    respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(json=payload)
    value = (await provider.get_current(REGION, NOW)).values[EnvKey.PTY]
    assert value.quality == Quality.VALID and value.value == code


def assert_failure(result, kind):
    assert result.error.error_type == kind
    assert set(result.values) == set(WEATHER_KEYS)
    assert all(v.quality == Quality.MISSING and v.value is None for v in result.values.values())


@pytest.mark.parametrize(
    ("code", "kind", "calls"),
    [
        ("30", "key_inactive", 1),
        ("31", "key_inactive", 1),
        ("32", "key_inactive", 1),
        ("20", "access_denied", 1),
        ("21", "key_inactive", 1),
        ("22", "quota_exceeded", 1),
        ("10", "bad_request", 1),
        ("11", "bad_request", 1),
        ("12", "bad_request", 1),
        ("03", "no_data", 1),
        ("01", "upstream_unavailable", 3),
        ("02", "upstream_unavailable", 3),
        ("04", "upstream_unavailable", 3),
        ("05", "upstream_unavailable", 3),
        ("33", "access_denied", 1),
        ("99", "unknown", 1),
    ],
)
async def test_json_errors(provider, respx_mock, code, kind, calls):
    route = respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(
        json={"response": {"header": {"resultCode": code, "resultMsg": "ignored"}}}
    )
    result = await provider.get_current(REGION, NOW)
    assert_failure(result, kind)
    assert result.error.result_code == code and route.call_count == calls


async def test_xml_error(provider, respx_mock):
    route = respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(
        text=(FIXTURES / "key_inactive.xml").read_text(encoding="utf-8")
    )
    assert_failure(await provider.get_current(REGION, NOW), ProviderErrorType.KEY_INACTIVE)
    assert route.call_count == 1


@pytest.mark.parametrize("body", ["broken", "<broken", "{}", "[]", '{"response": null}'])
async def test_bad_body(provider, respx_mock, body):
    route = respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(text=body)
    assert_failure(await provider.get_current(REGION, NOW), ProviderErrorType.PARSE_ERROR)
    assert route.call_count == 1


@pytest.mark.parametrize("failure", ["5xx", "timeout"])
async def test_retry_record_and_no_failure_cache(fake_key, respx_mock, failure):
    records = []
    provider = KmaWeatherProvider(fake_key, recorder=records.append)
    route = respx_mock.get(BASE_URL + "/getUltraSrtNcst")
    if failure == "5xx":
        route.respond(503)
    else:
        route.mock(side_effect=httpx.ReadTimeout("untrusted exception"))
    try:
        assert_failure(await provider.get_current(REGION, NOW), "upstream_unavailable")
        assert route.call_count == len(records) == 3
        assert all(not r.success and r.error_type == "upstream_unavailable" for r in records)
        assert all(r.cache_key == "55,127,20210628 0600" for r in records)
        await provider.get_current(REGION, NOW)
        assert route.call_count == len(records) == 6
    finally:
        await provider.aclose()


async def test_no_key_no_http(respx_mock):
    records = []
    provider = KmaWeatherProvider(None, recorder=records.append)
    try:
        assert_failure(await provider.get_current(REGION, NOW), "not_configured")
        assert not respx_mock.calls and not records
    finally:
        await provider.aclose()


async def test_concurrent_success(fake_key, respx_mock, payload):
    records = []
    provider = KmaWeatherProvider(fake_key, recorder=records.append)

    async def response(request):
        await asyncio.sleep(0.01)
        return httpx.Response(200, json=payload)

    route = respx_mock.get(BASE_URL + "/getUltraSrtNcst").mock(side_effect=response)
    try:
        results = await asyncio.gather(*(provider.get_current(REGION, NOW) for _ in range(10)))
        assert route.call_count == len(records) == 1
        assert sum(r.cache_hit for r in results) == 9
        assert all(r.values == results[0].values for r in results)
        await provider.get_current(REGION, NOW + timedelta(hours=1))
        assert route.call_count == 2
    finally:
        await provider.aclose()


async def test_no_secret_in_logs_or_errors(fake_key, respx_mock, caplog):
    key = fake_key.get_secret_value() + "+/=%"
    records = []
    caplog.set_level(logging.DEBUG)
    provider = KmaWeatherProvider(
        SecretStr(key), recorder=records.append, base_url="https://kma.test/service"
    )

    def response(request):
        assert request.url.params["serviceKey"] == key
        return httpx.Response(
            200, json={"response": {"header": {"resultCode": "30", "resultMsg": str(request.url)}}}
        )

    route = respx_mock.get("https://kma.test/service/getUltraSrtNcst").mock(side_effect=response)
    try:
        result = await provider.get_current(REGION, NOW)
        assert_failure(result, "key_inactive")
        route.mock(side_effect=httpx.ReadTimeout("secret URL " + key))
        timeout_result = await provider.get_current(REGION, NOW)
        assert_failure(timeout_result, "upstream_unavailable")
        combined = caplog.text + result.model_dump_json() + timeout_result.model_dump_json()
        combined += repr(records)
        assert key not in combined and quote(key, safe="") not in combined
        assert "serviceKey=" not in combined and "https://kma.test" not in combined
        assert "appears encoded" in caplog.text
    finally:
        await provider.aclose()


@pytest.mark.parametrize("items", [None, "", {}, {"item": []}])
async def test_empty_items(provider, payload, respx_mock, items):
    payload["response"]["body"]["items"] = items
    respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(json=payload)
    assert_failure(await provider.get_current(REGION, NOW), "no_data")


@pytest.mark.parametrize("field", ["baseDate", "baseTime", "nx", "obsrValue"])
async def test_malformed_item_does_not_leak_partial_result(provider, payload, respx_mock, field):
    payload["response"]["body"]["items"]["item"][-1][field] = "invalid"
    respx_mock.get(BASE_URL + "/getUltraSrtNcst").respond(json=payload)
    assert_failure(await provider.get_current(REGION, NOW), "parse_error")


async def test_retry_recovers_then_caches(fake_key, payload, respx_mock):
    records = []
    provider = KmaWeatherProvider(fake_key, recorder=records.append)
    route = respx_mock.get(BASE_URL + "/getUltraSrtNcst").mock(
        side_effect=[httpx.Response(503), httpx.Response(200, json=payload)]
    )
    try:
        assert (await provider.get_current(REGION, NOW)).error is None
        assert (await provider.get_current(REGION, NOW)).cache_hit
        assert route.call_count == len(records) == 2
        assert [r.success for r in records] == [False, True]
        assert [r.http_status for r in records] == [503, 200]
    finally:
        await provider.aclose()
