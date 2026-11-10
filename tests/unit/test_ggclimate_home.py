"""경기기후플랫폼: 가구 위치 주변 샘플링 (D-035). 외부 호출은 respx 로 막는다."""

import secrets

import pytest
from app.providers.ggclimate import GgClimateRegionProvider, NullRegionProvider
from pydantic import SecretStr
from test_ggclimate import REGION, WMS, grade_body

HOME = (127.013, 37.284)  # 이미 뭉갠(소수 3자리) 좌표


@pytest.fixture
async def provider():
    records = []
    instance = GgClimateRegionProvider(
        SecretStr(secrets.token_urlsafe(24)),
        grid=3,
        home_grid=3,
        home_delta_deg=0.0005,
        session_factory=None,
        recorder=records.append,
    )
    instance.records = records
    yield instance
    await instance.aclose()


def centers(route):
    """요청 bbox(ymin,xmin,ymax,xmax)의 중심 (lon, lat)."""
    points = []
    for call in route.calls:
        ymin, xmin, ymax, xmax = map(float, call.request.url.params["bbox"].split(","))
        points.append((round((xmin + xmax) / 2, 6), round((ymin + ymax) / 2, 6)))
    return points


async def test_samples_a_small_grid_around_the_household(provider, respx_mock):
    route = respx_mock.get(WMS).respond(json=grade_body(7))
    context = await provider.get_home_context(REGION, *HOME)
    assert route.call_count == 9
    lons = sorted({p[0] for p in centers(route)})
    lats = sorted({p[1] for p in centers(route)})
    assert lons == [127.0125, 127.013, 127.0135] and lats == [37.2835, 37.284, 37.2845]
    assert (context.value, context.sample_count, context.nodata_count) == (7.0, 9, 0)
    assert context.direction == "unconfirmed" and context.summary_method == "median"


async def test_nodata_points_are_counted_and_all_nodata_gives_nothing(provider, respx_mock):
    values = iter([3, None, 0, 5, 9, None, 7, 11, 5])
    respx_mock.get(WMS).mock(side_effect=lambda request: __import__("httpx").Response(
        200, json=grade_body(next(values))
    ))  # fmt: skip
    context = await provider.get_home_context(REGION, *HOME)
    assert (context.sample_count, context.nodata_count) == (5, 4)  # None·0·11 은 값 없음
    assert (context.value, context.value_min, context.value_max) == (5.0, 3.0, 9.0)
    respx_mock.get(WMS).respond(json=grade_body(None))
    assert await provider.get_home_context(REGION, 127.02, 37.29) is None


async def test_home_and_dong_summaries_do_not_share_a_cache_entry(provider, respx_mock):
    route = respx_mock.get(WMS).respond(json=grade_body(4))
    await provider.get_context(REGION)
    await provider.get_home_context(REGION, *HOME)
    assert route.call_count == 18
    await provider.get_home_context(REGION, *HOME)  # 같은 칸은 캐시에서
    await provider.get_context(REGION)
    assert route.call_count == 18
    await provider.get_home_context(REGION, 127.014, 37.284)  # 옆 칸은 새로 묻는다
    assert route.call_count == 27


async def test_call_log_never_carries_household_coordinates(provider, respx_mock):
    respx_mock.get(WMS).respond(json=grade_body(4))
    await provider.get_home_context(REGION, *HOME)
    keys = {record.cache_key for record in provider.records}
    assert keys == {f"home:{REGION.dong_code}"}
    assert not any("127.0" in key or "37.2" in key for key in keys)


async def test_failures_and_missing_key_give_nothing(provider, respx_mock):
    respx_mock.get(WMS).respond(500)
    assert await provider.get_home_context(REGION, *HOME) is None
    unconfigured = GgClimateRegionProvider(None, session_factory=None)
    assert await unconfigured.get_home_context(REGION, *HOME) is None
    await unconfigured.aclose()
    assert await NullRegionProvider().get_home_context(REGION, *HOME) is None
