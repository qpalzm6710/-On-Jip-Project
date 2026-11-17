"""경기기후플랫폼 어댑터 (D-025).

벤더 문서(`docs/vendor/경기기후플랫폼_OpenAPI_확인내용.txt`)의
"[실응답]"으로 확인된 형태만 재현한다.
외부 네트워크는 호출하지 않는다(respx 모킹, AGENTS.md 개발 환경).
"""

import secrets

import httpx
import pytest
from app.domain.regions import Region
from app.providers.ggclimate import (
    BASE_URL,
    GgClimateRegionProvider,
    NullRegionProvider,
    haversine_km,
    sample_points,
)
from pydantic import SecretStr

REGION = Region(
    dong_code="4111574000",
    sido="경기도",
    sigungu="수원시팔달구",
    eupmyeondong="행궁동",
    nx=60,
    ny=121,
    lon=127.013,
    lat=37.282,
)
WMS = BASE_URL + "/wms"
WFS = BASE_URL + "/wfs"


@pytest.fixture
def fake_key():
    # Generated mock credential, never an actual API key.
    return SecretStr(secrets.token_urlsafe(24))


@pytest.fixture
async def provider(fake_key):
    instance = GgClimateRegionProvider(fake_key, grid=3, session_factory=None)
    yield instance
    await instance.aclose()


def grade_body(value):
    """[실응답] GetFeatureInfo → {"features":[{"properties":{"GRAY_INDEX": 값}}]}"""
    if value is None:
        return {"features": [], "timeStamp": "2026-11-02T00:00:00Z"}
    return {
        "features": [{"properties": {"GRAY_INDEX": value}}],
        "timeStamp": "2026-11-02T00:00:00Z",
    }


# ---------- 샘플링 ----------


@pytest.mark.parametrize(("grid", "count"), [(1, 1), (3, 9), (5, 25)])
def test_sample_points_count(grid, count):
    points = sample_points(127.0, 37.0, grid, 0.006)
    assert len(points) == count
    assert len(set(points)) == count


def test_sample_points_extent_and_center():
    points = sample_points(127.0, 37.0, 5, 0.006)
    lons = [p[0] for p in points]
    lats = [p[1] for p in points]
    assert min(lons) == pytest.approx(126.994) and max(lons) == pytest.approx(127.006)
    assert min(lats) == pytest.approx(36.994) and max(lats) == pytest.approx(37.006)
    assert (127.0, 37.0) in [(round(x, 6), round(y, 6)) for x, y in points]
    assert sample_points(127.0, 37.0, 1, 0.006) == [(127.0, 37.0)]


def test_sample_points_rejects_bad_grid():
    with pytest.raises(ValueError, match="grid"):
        sample_points(127.0, 37.0, 0, 0.006)


def test_haversine_known_distance():
    # 위도 1도 ≈ 111km
    assert haversine_km(127.0, 37.0, 127.0, 38.0) == pytest.approx(111.2, abs=0.5)
    assert haversine_km(127.0, 37.0, 127.0, 37.0) == 0


# ---------- 더위 강도 등급 ----------


async def test_grade_median_over_samples(provider, respx_mock):
    """9개 지점 중앙값으로 요약하고, 샘플 수·범위를 함께 남긴다."""
    grades = iter([3, 5, 4, 6, 5, 5, 7, 5, 2])
    respx_mock.get(WMS).mock(
        side_effect=lambda request: httpx.Response(200, json=grade_body(next(grades)))
    )
    context = await provider.get_context(REGION)
    assert context is not None
    assert context.value == 5.0
    assert context.summary_method == "median"
    assert context.sample_count == 9 and context.nodata_count == 0
    assert context.value_min == 2.0 and context.value_max == 7.0
    assert context.unit == "등급(1~10)"
    assert context.dong_code == REGION.dong_code


async def test_direction_is_higher_is_worse_and_base_year_stays_unknown(provider, respx_mock):
    """D-045: 등급은 높을수록 덥다(행궁동 표본, D-044). 기준 시점은 추측하지 않는다 (AGENTS.md 9)."""
    respx_mock.get(WMS).respond(json=grade_body(7))
    context = await provider.get_context(REGION)
    assert context.direction == "higher_is_worse"
    assert context.base_year is None


# NaN 은 유효한 JSON 이 아니라 실응답으로 올 수 없다. 코드의 isfinite 방어만 남긴다.
@pytest.mark.parametrize("raw", [0, -1, 11, 999, None, "NoData", ""])
async def test_out_of_range_counts_as_nodata(provider, respx_mock, raw):
    """범례는 1~10이다. 0과 범위 밖 값은 의미가 미확인이라 등급으로 쓰지 않는다."""
    respx_mock.get(WMS).respond(json=grade_body(raw))
    assert await provider.get_context(REGION) is None


async def test_mixed_nodata_is_counted_not_dropped(provider, respx_mock):
    values = iter([4, 0, 6, None, 5, 0, 4, 6, 5])
    respx_mock.get(WMS).mock(
        side_effect=lambda request: httpx.Response(200, json=grade_body(next(values)))
    )
    context = await provider.get_context(REGION)
    assert context.sample_count == 6 and context.nodata_count == 3
    assert context.value == 5.0


@pytest.mark.parametrize(
    ("status", "body"),
    [
        (403, {"statusCode": "E002", "message": "API Key가 ..."}),
        (400, {"statusCode": "E001"}),
        (500, {}),
    ],
)
async def test_upstream_failures_give_no_context(provider, respx_mock, status, body):
    respx_mock.get(WMS).respond(status_code=status, json=body)
    assert await provider.get_context(REGION) is None


async def test_non_json_body_gives_no_context(provider, respx_mock):
    """[실응답] 막힌 요청은 text/plain '허용되지 않은 요청입니다.'로 온다."""
    respx_mock.get(WMS).respond(200, text="허용되지 않은 요청입니다.")
    assert await provider.get_context(REGION) is None


async def test_request_uses_confirmed_wms_parameters(provider, respx_mock):
    route = respx_mock.get(WMS).respond(json=grade_body(5))
    await provider.get_context(REGION)
    params = route.calls[0].request.url.params
    assert params["service"] == "WMS" and params["version"] == "1.3.0"
    assert params["request"] == "GetFeatureInfo"
    assert params["layers"] == params["query_layers"] == "spggcee:rst_thrcf_evl_41"
    assert params["crs"] == "EPSG:4326"
    assert params["info_format"] == "application/json"
    # [문서·실응답] EPSG:4326 일 때 bbox 는 ymin,xmin,ymax,xmax (위도 먼저)
    ymin, xmin, ymax, xmax = (float(v) for v in params["bbox"].split(","))
    assert ymin < ymax and xmin < xmax
    assert round(ymin, 2) == round(REGION.lat, 2) and round(xmin, 2) == round(REGION.lon, 2)


async def test_second_call_is_served_from_cache(provider, respx_mock):
    route = respx_mock.get(WMS).respond(json=grade_body(5))
    first = await provider.get_context(REGION)
    calls_after_first = route.call_count
    second = await provider.get_context(REGION)
    assert route.call_count == calls_after_first  # 래스터는 정적이라 다시 부르지 않는다
    assert second.value == first.value and second.fetched_at == first.fetched_at


async def test_region_without_coordinates_is_skipped(provider, respx_mock):
    route = respx_mock.get(WMS).respond(json=grade_body(5))
    assert await provider.get_context(REGION.model_copy(update={"lat": None})) is None
    assert route.call_count == 0


# ---------- 무더위쉼터 ----------


def shelter_feature(name, lon=127.015, lat=37.284, **overrides):
    props = {
        "rstar_nm": name,
        "stdg_nm": "행궁동",
        "fclt_type_nm": "경로당",
        "actc_ppltn_cnt": "30",
        "aircon_cnt": "2",
        "nght_opn_yn": "Y",
        "hldy_opn_yn": "N",
        "lctn_road_nm_addr": "경기도 수원시 팔달구 정조로 1",
        "lctn_lotno_addr": "경기도 수원시 팔달구 남창동 1",
        "mng_inst_nm": "행궁동 주민센터",
        "mng_inst_telno": "031-000-0000",
        "lat": str(lat),
        "lot": str(lon),
        "data_crtr_ymd": "20261001",
    }
    props.update(overrides)
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
        "properties": props,
    }


async def test_shelters_parse_confirmed_attributes(provider, respx_mock):
    respx_mock.get(WFS).respond(json={"features": [shelter_feature("행궁동 경로당")]})
    shelters = await provider.get_shelters(REGION)
    assert len(shelters) == 1
    s = shelters[0]
    assert s.name == "행궁동 경로당"
    assert s.aircon_count == 2 and s.capacity == 30
    assert s.night_open is True and s.holiday_open is False
    assert s.road_address == "경기도 수원시 팔달구 정조로 1"
    assert s.manager_tel == "031-000-0000"
    assert s.data_base_date == "20261001"
    assert s.distance_km is not None and s.distance_km < 1


async def test_shelters_sorted_by_distance_and_limited(provider, respx_mock):
    respx_mock.get(WFS).respond(
        json={
            "features": [
                shelter_feature("먼 곳", lon=127.10, lat=37.35),
                shelter_feature("가까운 곳", lon=127.0135, lat=37.2825),
                shelter_feature("중간", lon=127.03, lat=37.29),
            ]
        }
    )
    shelters = await provider.get_shelters(REGION, limit=2)
    assert [s.name for s in shelters] == ["가까운 곳", "중간"]


async def test_shelter_without_name_is_dropped(provider, respx_mock):
    respx_mock.get(WFS).respond(
        json={"features": [shelter_feature("", rstar_nm=" "), shelter_feature("정상 쉼터")]}
    )
    assert [s.name for s in await provider.get_shelters(REGION)] == ["정상 쉼터"]


async def test_shelter_falls_back_to_lat_lot_attributes(provider, respx_mock):
    feature = shelter_feature("좌표 없는 쉼터")
    feature["geometry"] = None
    respx_mock.get(WFS).respond(json={"features": [feature]})
    shelters = await provider.get_shelters(REGION)
    assert shelters[0].distance_km is not None


@pytest.mark.parametrize("raw", ["", "  ", "x", None])
async def test_unknown_yn_is_none_not_false(provider, respx_mock, raw):
    """Y/N 이 아니면 '아니오'로 단정하지 않는다 (결측을 값으로 바꾸지 않는다)."""
    respx_mock.get(WFS).respond(json={"features": [shelter_feature("쉼터", nght_opn_yn=raw)]})
    assert (await provider.get_shelters(REGION))[0].night_open is None


async def test_shelter_request_uses_confirmed_wfs_parameters(provider, respx_mock):
    route = respx_mock.get(WFS).respond(json={"features": []})
    await provider.get_shelters(REGION)
    params = route.calls[0].request.url.params
    assert params["service"] == "WFS" and params["version"] == "1.1.0"
    assert params["request"] == "GetFeature"
    assert params["typeName"] == "spggcee:swtr_rstar"
    assert params["outputFormat"] == "application/json"
    assert params["srsname"] == "EPSG:4326"
    assert 1 <= int(params["maxfeatures"]) <= 1000


async def test_shelter_failure_gives_empty_list(provider, respx_mock):
    respx_mock.get(WFS).respond(403, json={"statusCode": "E002"})
    assert await provider.get_shelters(REGION) == []


# ---------- 키 보호 ----------


async def test_key_is_sent_but_never_recorded_or_logged(fake_key, respx_mock, caplog):
    records = []
    provider = GgClimateRegionProvider(
        fake_key, grid=1, session_factory=None, recorder=records.append
    )
    try:
        respx_mock.get(WMS).respond(json=grade_body(5))
        with caplog.at_level("DEBUG"):
            await provider.get_context(REGION)
    finally:
        await provider.aclose()
    secret = fake_key.get_secret_value()
    assert records and all(secret not in str(r.cache_key) for r in records)
    assert all("apiKey" not in str(r.cache_key) for r in records)
    assert secret not in caplog.text and "apiKey" not in caplog.text


# ---------- Null provider ----------


async def test_null_provider_reports_pending():
    null = NullRegionProvider()
    assert null.status() == "자료 미확보"
    assert await null.get_context(REGION) is None
    assert await null.get_shelters(REGION) == []


async def test_provider_without_key_is_not_configured():
    provider = GgClimateRegionProvider(None, session_factory=None)
    try:
        assert provider.status() == "자료 미확보"
        assert await provider.get_context(REGION) is None
        assert await provider.get_shelters(REGION) == []
    finally:
        await provider.aclose()
