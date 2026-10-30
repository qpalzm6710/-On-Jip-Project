import asyncio
import json
import logging
import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import quote

import httpx
import pytest
import respx
from app.db.models import Base, DongStationMapping
from app.db.session import create_database
from app.domain.enums import AIR_KEYS, EnvKey, Mode, ProviderErrorType, Quality
from app.domain.regions import Region
from app.providers.airkorea import AIR_OPERATION, AirKoreaProvider, to_tm
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

FIXTURES = Path(__file__).resolve().parents[2] / "data/fixtures/airkorea"
BASE = "https://air.test/B552584"
NOW = datetime(2020, 11, 25, 4, 5, tzinfo=UTC)
REGION = Region(
    dong_code="4111156000",
    sido="경기도",
    sigungu="수원시장안구",
    eupmyeondong="파장동",
    nx=60,
    ny=121,
    # No coordinates: these tests exercise the getTMStdrCrdnt name fallback (QA E2).
)


def fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8-sig"))


def response(items, total=None):
    return {
        "response": {
            "header": {"resultCode": "00"},
            "body": {"items": items, "totalCount": len(items) if total is None else total},
        }
    }


def tm_row(**changes):
    row = fixture("tm.json")["response"]["body"]["items"][0]
    row.update(sidoName=REGION.sido, sggName="수원시 장안구", umdName=REGION.eupmyeondong)
    row.update(changes)
    return row


@pytest.fixture
def db(tmp_path, test_database_url):
    engine, _ = create_database(test_database_url(f"sqlite:///{(tmp_path / 'air.db').as_posix()}"))
    Base.metadata.create_all(engine)
    yield sessionmaker(engine)
    engine.dispose()


@pytest.fixture
async def provider(db, monkeypatch):
    # Generated test credential only, sourced via environment; never a real or stored key.
    monkeypatch.setenv("AIRKOREA_SERVICE_KEY", secrets.token_urlsafe(24) + "+/=")
    import os

    records = []
    p = AirKoreaProvider(
        SecretStr(os.environ["AIRKOREA_SERVICE_KEY"]),
        session_factory=db,
        recorder=records.append,
        base_url=BASE,
    )
    p.records = records
    yield p
    await p.aclose()


def seed(db, dong=REGION.dong_code, distance=1.0):
    with db() as session:
        session.add(
            DongStationMapping(
                dong_code=dong,
                mode="live",
                station_name="종로구",
                station_addr="문서 예시 주소",
                distance_km=distance,
                tm_x=200089.126044,
                tm_y=453946.42329,
                coord_system="TM (AirKorea getTMStdrCrdnt)",
                source="airkorea.getTMStdrCrdnt/getNearbyMsrstnList/getMsrstnList",
                resolved_at=NOW,
            )
        )
        session.commit()


def air_route(mock, payload=None):
    return mock.get(f"{BASE}/ArpltnInforInqireSvc/{AIR_OPERATION}").mock(
        return_value=httpx.Response(200, json=payload or fixture("air_normal.json"))
    )


def mapping_routes(mock, rows=None):
    tm = mock.get(f"{BASE}/MsrstnInfoInqireSvc/getTMStdrCrdnt").mock(
        return_value=httpx.Response(200, json=response(rows if rows is not None else [tm_row()]))
    )
    nearby = mock.get(f"{BASE}/MsrstnInfoInqireSvc/getNearbyMsrstnList").mock(
        return_value=httpx.Response(
            200, json=response([{"stationName": "종로구", "addr": "문서 예시 주소", "tm": "1.0"}])
        )
    )
    detail = mock.get(f"{BASE}/MsrstnInfoInqireSvc/getMsrstnList").mock(
        return_value=httpx.Response(200, json=fixture("station.json"))
    )
    return tm, nearby, detail


def assert_missing(result, kind):
    assert set(result.values) == set(AIR_KEYS)
    assert all(v.value is None and v.quality == Quality.MISSING for v in result.values.values())
    assert result.error.error_type == kind
    assert not result.cache_hit


async def test_mapping_disambiguation_persistence_and_normal_values(provider, db):
    with respx.mock(assert_all_called=True) as mock:
        tm, nearby, detail = mapping_routes(
            mock, [tm_row(sggName="다른시"), tm_row(), tm_row(sidoName="다른도")]
        )
        air = air_route(mock)
        result = await provider.get_current(REGION, NOW)
        assert result.error is None
        assert result.station.station_name == "종로구"
        assert result.values[EnvKey.PM10].value == 73
        assert result.values[EnvKey.PM25].value == 44
        for key in (EnvKey.PM10_GRADE, EnvKey.PM25_GRADE):
            assert result.values[key].value == 2
            assert result.values[key].unit == "grade"
        assert result.values[EnvKey.PM10].unit == "㎍/㎥"
        assert all(
            v.observed_at == datetime(2020, 11, 25, 4, tzinfo=UTC) for v in result.values.values()
        )
        assert all(v.source == f"airkorea.{AIR_OPERATION}" for v in result.values.values())
        assert air.calls[0].request.url.params["ver"] == "1.3"
        assert "ver" not in nearby.calls[0].request.url.params
        assert float(nearby.calls[0].request.url.params["tmX"]) == 200089.126044
        assert float(nearby.calls[0].request.url.params["tmY"]) == 453946.42329
        assert air.calls[0].request.url.params["serviceKey"] == provider._key.get_secret_value()
        cached = await provider.get_current(REGION, NOW)
        assert cached.cache_hit and cached.values == result.values
        assert len(provider.records) == 4
        other = AirKoreaProvider(
            provider._key, session_factory=db, base_url=BASE, recorder=provider.records.append
        )
        try:
            again = await other.get_current(REGION, NOW)
            assert again.station == result.station
            assert again.error is None
        finally:
            await other.aclose()
        assert (tm.call_count, nearby.call_count, detail.call_count, air.call_count) == (1, 1, 1, 1)
        assert len(provider.records) == 4
    with db() as session:
        row = session.scalar(select(DongStationMapping))
        assert row.tm_x == 200089.126044 and row.tm_y == 453946.42329
        assert row.distance_km == 1 and "getMsrstnList" in row.source


@pytest.mark.parametrize(
    "rows, message, kind",
    [
        ([], "not found", ProviderErrorType.STATION_NOT_FOUND),
        ([tm_row(sggName="다른시")], "not found", ProviderErrorType.STATION_NOT_FOUND),
        ([tm_row(), tm_row()], "ambiguous", ProviderErrorType.NO_DATA),
    ],
)
async def test_no_arbitrary_mapping(provider, rows, message, kind):
    with respx.mock(assert_all_called=False) as mock:
        tm, nearby, detail = mapping_routes(mock, rows)
        result = await provider.get_current(REGION, NOW)
        assert_missing(result, kind)
        assert message in result.error.result_msg
        assert tm.call_count == 1 and not nearby.called and not detail.called


async def test_pagination_checks_duplicate_on_later_page(provider):
    with respx.mock() as mock:
        route = mock.get(f"{BASE}/MsrstnInfoInqireSvc/getTMStdrCrdnt").mock(
            side_effect=[
                httpx.Response(200, json=response([tm_row()], total=2)),
                httpx.Response(200, json=response([tm_row()], total=2)),
            ]
        )
        result = await provider.get_current(REGION, NOW)
        assert_missing(result, ProviderErrorType.NO_DATA)
        assert "ambiguous" in result.error.result_msg
        assert route.calls[1].request.url.params["pageNo"] == "2"


async def test_next_nearest_with_both_pm(provider):
    with respx.mock() as mock:
        _, nearby, detail = mapping_routes(mock)
        nearby.mock(
            return_value=httpx.Response(
                200,
                json=response(
                    [{"stationName": "종로구", "tm": "2.0"}, {"stationName": "부발읍", "tm": "1.0"}]
                ),
            )
        )
        detail.mock(
            side_effect=lambda request: httpx.Response(
                200,
                json=response(
                    [
                        {
                            "stationName": request.url.params["stationName"],
                            "item": "PM10"
                            if request.url.params["stationName"] == "부발읍"
                            else "PM10, PM2.5",
                        }
                    ]
                ),
            )
        )
        air_route(mock)
        result = await provider.get_current(REGION, NOW)
        assert result.station.station_name == "종로구" and result.station.distance_km == 2
        assert detail.call_count == 2
        assert detail.calls[0].request.url.params["stationName"] == "부발읍"


@pytest.mark.parametrize("value", ["-", None, "", " ", "NaN", "-1"])
async def test_missing_never_imputed(provider, db, value):
    seed(db)
    payload = fixture("air_normal.json")
    item = payload["response"]["body"]["items"][0]
    item.update(
        pm10Value=value,
        pm25Value=value,
        pm10Grade1h=value,
        pm25Grade1h=value,
        pm10Grade="1",
        pm25Grade="1",
    )
    with respx.mock() as mock:
        air_route(mock, payload)
        result = await provider.get_current(REGION, NOW)
        assert result.error is None
        assert all(v.value is None and v.quality == Quality.MISSING for v in result.values.values())


async def test_flags_and_partial_values(provider, db):
    seed(db)
    payload = fixture("air_normal.json")
    payload["response"]["body"]["items"][0].update(
        pm10Flag="점검및교정", pm25Flag="자료이상", pm25Grade1h=""
    )
    with respx.mock() as mock:
        air_route(mock, payload)
        result = await provider.get_current(REGION, NOW)
    assert result.values[EnvKey.PM10].quality == Quality.SUSPECT
    assert result.values[EnvKey.PM10_GRADE].quality == Quality.SUSPECT
    assert result.values[EnvKey.PM10].note == "점검및교정"
    assert result.values[EnvKey.PM25].quality == Quality.SUSPECT
    assert result.values[EnvKey.PM25_GRADE].quality == Quality.MISSING
    assert result.values[EnvKey.PM25_GRADE].note == "자료이상"


async def test_station_cache_ttl_concurrency_and_failed_refresh(provider, db):
    seed(db)
    ticks = [0]
    provider._cache._clock = lambda: NOW + timedelta(seconds=ticks[0])
    with respx.mock() as mock:

        async def delayed(request):
            await asyncio.sleep(0.01)
            return httpx.Response(200, json=fixture("air_normal.json"))

        route = air_route(mock).mock(side_effect=delayed)
        results = await asyncio.gather(*(provider.get_current(REGION, NOW) for _ in range(10)))
        assert route.call_count == len(provider.records) == 1
        assert sum(r.cache_hit for r in results) == 9
        assert all(r.values == results[0].values for r in results)
        ticks[0] = 3599
        assert (await provider.get_current(REGION, NOW)).cache_hit
        assert route.call_count == 1
        ticks[0] = 3600
        fresh = await provider.get_current(REGION, NOW)
        assert not fresh.cache_hit and route.call_count == 2
        assert fresh.values[EnvKey.PM10].fetched_at > results[0].values[EnvKey.PM10].fetched_at
        ticks[0] = 7200
        route.mock(side_effect=None, return_value=httpx.Response(503, text="down"))
        failed = await provider.get_current(REGION, NOW)
        assert_missing(failed, ProviderErrorType.UPSTREAM_UNAVAILABLE)
        assert route.call_count == len(provider.records) == 4
        assert all(not r.success for r in provider.records[-2:])


async def test_same_station_other_dong_preserves_own_distance(provider, db):
    seed(db)
    seed(db, dong="4111157000", distance=2)
    with respx.mock() as mock:
        route = air_route(mock)
        first = await provider.get_current(REGION, NOW)
        second = await provider.get_current(
            REGION.model_copy(update={"dong_code": "4111157000"}), NOW
        )
        assert second.cache_hit and route.call_count == 1
        assert first.station.distance_km == 1 and second.station.distance_km == 2
        assert first.values == second.values


@pytest.mark.parametrize(
    "code,kind,retries",
    [
        ("30", "key_inactive", 1),
        ("31", "key_inactive", 1),
        ("32", "key_inactive", 1),
        ("20", "access_denied", 1),
        ("22", "quota_exceeded", 1),
        ("10", "bad_request", 1),
        ("11", "bad_request", 1),
        ("12", "bad_request", 1),
        ("03", "no_data", 1),
        ("01", "upstream_unavailable", 2),
        ("02", "upstream_unavailable", 2),
        ("04", "upstream_unavailable", 2),
        ("05", "upstream_unavailable", 2),
        ("34", "parse_error", 1),
        ("99", "parse_error", 1),
    ],
)
async def test_error_codes_and_attempt_limits(provider, db, code, kind, retries):
    seed(db)
    with respx.mock() as mock:
        route = air_route(mock, {"response": {"header": {"resultCode": code}}})
        result = await provider.get_current(REGION, NOW)
        assert_missing(result, kind)
        assert result.error.result_code == code
        assert route.call_count == len(provider.records) == retries
        assert all(r.error_type == kind and not r.success for r in provider.records)


async def test_xml_key_inactive_and_no_secret_logs(provider, db, caplog):
    seed(db)
    caplog.set_level(logging.DEBUG)
    with respx.mock() as mock:
        xml = (FIXTURES / "key_inactive.xml").read_text(encoding="utf-8-sig")
        route = air_route(mock).mock(return_value=httpx.Response(200, text=xml))
        result = await provider.get_current(REGION, NOW)
    assert_missing(result, ProviderErrorType.KEY_INACTIVE)
    assert route.call_count == len(provider.records) == 1
    secret = provider._key.get_secret_value()
    assert secret not in caplog.text and quote(secret, safe="") not in caplog.text
    assert "[REDACTED]" in caplog.text
    assert secret not in result.model_dump_json() + repr(provider.records)


async def test_no_key_no_http(db):
    with respx.mock() as mock:
        provider = AirKoreaProvider(None, session_factory=db, base_url=BASE)
        try:
            result = await provider.get_current(REGION, NOW)
        finally:
            await provider.aclose()
        assert_missing(result, ProviderErrorType.NOT_CONFIGURED)
        assert not mock.calls


async def test_timeout_is_retried_without_leaking_exception(provider, db, caplog):
    seed(db)
    caplog.set_level(logging.DEBUG)
    with respx.mock() as mock:
        route = air_route(mock).mock(
            side_effect=httpx.ReadTimeout(provider._key.get_secret_value())
        )
        result = await provider.get_current(REGION, NOW)
    assert_missing(result, ProviderErrorType.UPSTREAM_UNAVAILABLE)
    assert route.call_count == len(provider.records) == 2
    assert provider._key.get_secret_value() not in caplog.text + result.model_dump_json()


@pytest.mark.parametrize(
    "body",
    [
        "not-json",
        {"response": {"header": {"resultCode": "bad"}}},
        response([]),
        response([{"dataTime": "invalid"}]),
        {"response": {"header": {"resultCode": "00"}, "body": {"items": "wrong"}}},
    ],
)
async def test_bad_response_or_empty(provider, db, body):
    seed(db)
    with respx.mock() as mock:
        route = air_route(mock).mock(
            return_value=(
                httpx.Response(200, text=body)
                if isinstance(body, str)
                else httpx.Response(200, json=body)
            )
        )
        result = await provider.get_current(REGION, NOW)
    expected = "no_data" if body == response([]) else "parse_error"
    assert_missing(result, expected)
    assert route.call_count == 1


async def test_retry_then_success(provider, db):
    seed(db)
    with respx.mock() as mock:
        route = air_route(mock).mock(
            side_effect=[httpx.Response(500), httpx.Response(200, json=fixture("air_normal.json"))]
        )
        result = await provider.get_current(REGION, NOW)
    assert result.error is None and result.values[EnvKey.PM10].value == 73
    assert route.call_count == 2
    assert [r.success for r in provider.records] == [False, True]


@pytest.mark.parametrize(
    "items",
    [
        [],
        [{"stationName": "종로구"}],
        [{"stationName": "종로구", "item": "PM10"}],
        [{"stationName": "종로구", "item": "PM10, PM2.5"}] * 2,
    ],
)
async def test_unconfirmed_or_unsupported_capabilities_fail_closed(provider, db, items):
    with respx.mock() as mock:
        _, _, detail = mapping_routes(mock)
        detail.mock(return_value=httpx.Response(200, json=response(items)))
        result = await provider.get_current(REGION, NOW)
        # A confirmed PM10-only station is skipped -> no station with both PM items (QA E2).
        only_pm10 = items == [{"stationName": "종로구", "item": "PM10"}]
        kind = ProviderErrorType.STATION_NOT_FOUND if only_pm10 else ProviderErrorType.NO_DATA
        assert_missing(result, kind)
        assert len(mock.calls) == len(provider.records) == 3
    with db() as session:
        assert session.get(DongStationMapping, REGION.dong_code) is None


@pytest.mark.parametrize("value", ["0", "5", "1.5"])
async def test_invalid_grade_does_not_affect_concentration(provider, db, value):
    seed(db)
    payload = fixture("air_normal.json")
    payload["response"]["body"]["items"][0]["pm10Grade1h"] = value
    with respx.mock() as mock:
        air_route(mock, payload)
        result = await provider.get_current(REGION, NOW)
    assert result.values[EnvKey.PM10_GRADE].quality == Quality.MISSING
    assert result.values[EnvKey.PM10_GRADE].value is None
    assert result.values[EnvKey.PM10].quality == Quality.VALID
    assert result.values[EnvKey.PM10].value == 73
    assert result.values[EnvKey.PM25_GRADE].value == 2


async def test_concurrent_initial_mapping_only_resolved_once(provider):
    with respx.mock() as mock:
        tm, nearby, detail = mapping_routes(mock)
        air = air_route(mock)
        results = await asyncio.gather(*(provider.get_current(REGION, NOW) for _ in range(10)))
    assert all(r.error is None for r in results)
    assert (tm.call_count, nearby.call_count, detail.call_count, air.call_count) == (1, 1, 1, 1)
    assert len(provider.records) == 4


async def test_echoed_upstream_message_does_not_leak(provider, db, caplog):
    seed(db)
    caplog.set_level(logging.DEBUG)
    secret = provider._key.get_secret_value()
    with respx.mock() as mock:
        air_route(mock, {"response": {"header": {"resultCode": "30", "resultMsg": secret}}})
        result = await provider.get_current(REGION, NOW)
    assert_missing(result, ProviderErrorType.KEY_INACTIVE)
    assert secret not in caplog.text + result.model_dump_json() + repr(provider.records)


async def test_mapping_mode_conflict_not_overwritten(provider, db):
    seed(db)
    with db() as session:
        session.get(DongStationMapping, REGION.dong_code).mode = Mode.DEMO
        session.commit()
    with respx.mock() as mock:
        result = await provider.get_current(REGION, NOW)
        assert_missing(result, ProviderErrorType.NO_DATA)
        assert not mock.calls
    with db() as session:
        assert session.get(DongStationMapping, REGION.dong_code).mode == Mode.DEMO


async def test_invalid_nearby_station_is_parse_error(provider):
    with respx.mock(assert_all_called=False) as mock:
        _, nearby, _ = mapping_routes(mock)
        nearby.mock(
            return_value=httpx.Response(200, json=response([{"stationName": 123, "tm": "1.0"}]))
        )
        result = await provider.get_current(REGION, NOW)
        assert_missing(result, ProviderErrorType.PARSE_ERROR)


async def test_nontransient_request_error_not_retried(provider, db):
    seed(db)
    with respx.mock() as mock:
        route = air_route(mock).mock(side_effect=httpx.DecodingError("invalid content encoding"))
        result = await provider.get_current(REGION, NOW)
    assert_missing(result, ProviderErrorType.PARSE_ERROR)
    assert route.call_count == len(provider.records) == 1


# ---------- QA E2: lon/lat -> EPSG:5181 TM, nearest station ----------

HAENGGUNG = Region(
    dong_code="4111574000",
    sido="경기도",
    sigungu="수원시팔달구",
    eupmyeondong="행궁동",
    nx=61,
    ny=121,
    lon=127.014752777777,
    lat=37.2812527777777,
)


def test_to_tm_central_belt_reference_points():
    """EPSG:5181 = TM 중부원점 (lon0 127, lat0 38, x0 200000, y0 500000)."""
    assert to_tm(127.0, 38.0) == (200000.0, 500000.0)
    x, y = to_tm(HAENGGUNG.lon, HAENGGUNG.lat)
    # Guide example values are ~2e5 / 4e5 for Gyeonggi; 행궁동 is ~1.3 km east, ~80 km south.
    assert 200000 < x < 203000 and 419000 < y < 421000


async def test_coordinates_skip_name_search_and_store_mapping(provider, db):
    with respx.mock(assert_all_called=False) as mock:
        tm, nearby, detail = mapping_routes(mock)
        air_route(mock)
        result = await provider.get_current(HAENGGUNG, NOW)
        assert result.error is None
        assert not tm.called  # 행궁동 returns nothing from getTMStdrCrdnt in live
        x, y = to_tm(HAENGGUNG.lon, HAENGGUNG.lat)
        params = nearby.calls[0].request.url.params
        assert (float(params["tmX"]), float(params["tmY"])) == (x, y)
        assert "ver" not in params
        assert result.station.coord_system.startswith("EPSG:5181")
        again = await provider.get_current(HAENGGUNG, NOW)
        assert again.station == result.station
        assert nearby.call_count == detail.call_count == 1  # mapping resolved once
    with db() as session:
        row = session.get(DongStationMapping, HAENGGUNG.dong_code)
        assert row.station_name == "종로구" and row.distance_km == 1.0
        assert row.coord_system.startswith("EPSG:5181") and row.tm_x == x
        assert row.resolved_at is not None


async def test_nearest_station_is_chosen(provider):
    with respx.mock(assert_all_called=False) as mock:
        _, nearby, detail = mapping_routes(mock)
        nearby.mock(
            return_value=httpx.Response(
                200,
                json=response(
                    [
                        {"stationName": "먼곳", "addr": "a", "tm": "4.4"},
                        {"stationName": "종로구", "addr": "b", "tm": "0.8"},
                    ]
                ),
            )
        )
        air_route(mock)
        result = await provider.get_current(HAENGGUNG, NOW)
        assert result.station.station_name == "종로구"
        assert result.station.distance_km == 0.8


async def test_no_nearby_station_is_station_not_found(provider):
    with respx.mock(assert_all_called=False) as mock:
        _, nearby, _ = mapping_routes(mock)
        nearby.mock(return_value=httpx.Response(200, json=response([])))
        result = await provider.get_current(HAENGGUNG, NOW)
        assert_missing(result, ProviderErrorType.STATION_NOT_FOUND)


async def test_station_without_values_is_no_data(provider):
    with respx.mock(assert_all_called=False) as mock:
        mapping_routes(mock)
        air_route(mock, response([]))
        result = await provider.get_current(HAENGGUNG, NOW)
        assert_missing(result, ProviderErrorType.NO_DATA)
        assert result.station.station_name == "종로구"
