"""경기기후플랫폼 Open&Share API 어댑터 (D-025).

공식 기술문서가 없다. 모든 엔드포인트·파라미터·속성명은
`docs/vendor/경기기후플랫폼_OpenAPI_확인내용.txt`의 "[문서]"·"[실응답]"으로 확인된 것만 쓴다.
"[미확인]"은 추측하지 않는다 (AGENTS.md 9).

두 레이어를 쓴다.
1. `spggcee:rst_thrcf_evl_41` 폭염 시 더위 강도 등급지도 (래스터, 시군별 10단계)
   → WMS GetFeatureInfo로 `GRAY_INDEX`를 읽는다. 건물 단위 해상도라 한 점이 행정동을 대표하지
     못하므로(vendor note 4) 행정동 대표점 주변을 격자로 다중 샘플링해 중앙값으로 요약한다.
   → 등급 방향(10이 가장 더운지)은 미확인이므로 direction은 항상 "unconfirmed"다. 화면은
     '기준 확인 중(참고용)' 배지를 함께 보여야 한다.
   → 등급은 시군 안에서 매긴 상대 등급이다. 다른 시군과 직접 비교하지 않는다.
   → 실외 더위 강도다. 세대 실내 상태로 쓰지 않는다(설계서 2.3절). 규칙 엔진의 4단계 판단에
     넣지 않고 화면 참고 정보로만 쓴다.
2. `spggcee:swtr_rstar` 무더위쉼터 (점, WFS)
   → [4단계] 가드레일에서 냉방 가동이 어려운 가구에 안내한다.

래스터는 LiDAR 기반 분석 산출물이라 시간에 따라 변하지 않는다. 그래서 캐시 TTL을 길게 둔다
(기본 24시간). 호출 한도는 미확인이므로 보수적으로 동작한다.
"""

import asyncio
import logging
import math
import time
from contextvars import ContextVar
from datetime import UTC, datetime
from statistics import median

import httpx
from pydantic import BaseModel, SecretStr
from sqlalchemy.exc import SQLAlchemyError

from app.domain.enums import Mode, ProviderErrorType
from app.domain.env import RegionContext, Shelter
from app.domain.regions import Region

from .base import CallRecorder, ProviderCallRecord, null_recorder
from .cache import CacheBusy, DailyLimitExceeded, DatabaseCache

BASE_URL = "https://climate.gg.go.kr/ols/api/geoserver"
HEAT_LAYER = "spggcee:rst_thrcf_evl_41"
SHELTER_LAYER = "spggcee:swtr_rstar"
SOURCE = "ggclimate"
INDICATOR = "폭염 시 더위 강도 등급 (평균복사온도 등급지도)"
# 범례 실응답: NoData, 1~10. 0은 등급 범위 밖이고 의미가 미확인이라 '값 없음'으로 센다.
GRADE_MIN, GRADE_MAX = 1, 10


class _ShelterList(BaseModel):
    """DatabaseCache는 pydantic 모델을 직렬화한다. 목록을 감싸는 최소 래퍼."""

    items: list[Shelter] = []


_private_call = ContextVar("ggclimate_private_call", default=False)


class _PrivateCallFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        # HTTPX logs whole URLs at INFO and ours carries apiKey. Suppress only our requests.
        return not _private_call.get()


for _logger in (
    "httpx",
    "httpcore.connection",
    "httpcore.http11",
    "httpcore.http2",
    "httpcore.proxy",
    "httpcore.socks",
):
    logging.getLogger(_logger).addFilter(_PrivateCallFilter())


def sample_points(lon: float, lat: float, grid: int, delta_deg: float) -> list[tuple[float, float]]:
    """행정동 대표점 주변 grid x grid 격자 좌표. vendor note 4의 ±0.006° 표본과 같은 방식."""
    if grid < 1:
        raise ValueError("grid must be >= 1")
    if grid == 1:
        return [(lon, lat)]
    step = (2 * delta_deg) / (grid - 1)
    return [
        (lon - delta_deg + col * step, lat - delta_deg + row * step)
        for row in range(grid)
        for col in range(grid)
    ]


def _yn(raw: object) -> bool | None:
    text = str(raw).strip().upper() if raw is not None else ""
    return True if text == "Y" else False if text == "N" else None


def _int(raw: object) -> int | None:
    try:
        value = int(float(str(raw).strip()))
    except (TypeError, ValueError):
        return None
    return value if value >= 0 else None


def _text(raw: object) -> str | None:
    text = str(raw).strip() if raw is not None else ""
    return text or None


def haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


class NullRegionProvider:
    """키가 없거나 연동을 끈 경우. 화면은 '지역 열환경 자료 준비 중'을 보여 준다."""

    def __init__(self, status: str = "자료 미확보") -> None:
        self._status = status

    async def get_context(self, region: Region) -> RegionContext | None:
        return None

    async def get_home_context(
        self, region: Region, lon: float, lat: float
    ) -> RegionContext | None:
        return None

    async def get_shelters(self, region: Region, limit: int = 3) -> list[Shelter]:
        return []

    def status(self) -> str:
        return self._status


class GgClimateRegionProvider:
    """WMS GetFeatureInfo(더위 등급) + WFS GetFeature(무더위쉼터).

    실패는 조용히 None/빈 목록으로 끝난다. 지역 열환경은 4단계 판단에 쓰지 않는 참고 정보라
    외기 자료처럼 보류를 유발하지 않는다. 실패 사유는 provider_call_log에만 남는다.
    """

    def __init__(
        self,
        api_key: SecretStr | None,
        *,
        mode: Mode = Mode.LIVE,
        grid: int = 5,
        delta_deg: float = 0.006,
        shelter_radius_deg: float = 0.02,
        home_grid: int = 3,
        home_delta_deg: float = 0.0005,
        timeout_s: float = 5.0,
        request_timeout_s: float = 20.0,
        concurrency: int = 5,
        cache_ttl_s: int = 86400,
        daily_call_limit: int = 0,
        session_factory=None,
        recorder: CallRecorder = null_recorder,
        base_url: str | None = None,
    ) -> None:
        if grid < 1 or home_grid < 1:
            raise ValueError("grid must be >= 1")
        if delta_deg <= 0 or shelter_radius_deg <= 0 or home_delta_deg <= 0:
            raise ValueError("degree extents must be positive")
        self._home_grid = home_grid
        self._home_delta = home_delta_deg
        self._key = api_key
        self._mode = mode
        self._grid = grid
        self._delta = delta_deg
        self._shelter_radius = shelter_radius_deg
        self._url = (base_url or BASE_URL).rstrip("/")
        self._http_timeout_s = timeout_s
        self._request_timeout_s = request_timeout_s
        self._client = httpx.AsyncClient(timeout=timeout_s, follow_redirects=False)
        self._semaphore = asyncio.Semaphore(concurrency)
        self._heat_cache = DatabaseCache(
            session_factory, "ggclimate", mode, RegionContext, ttl_s=cache_ttl_s
        )
        self._shelter_cache = DatabaseCache(
            session_factory, "ggclimate_shelter", mode, _ShelterList, ttl_s=cache_ttl_s
        )
        self._recorder = recorder
        self._daily_call_limit = daily_call_limit or None

    def status(self) -> str:
        return "완료" if self._configured else "자료 미확보"

    @property
    def _configured(self) -> bool:
        return bool(self._key and self._key.get_secret_value().strip())

    def _record(self, operation: str, cache_key: str, called, started, success, status, kind):
        self._heat_cache.record(
            ProviderCallRecord(
                provider="ggclimate",
                operation=operation,
                cache_key=cache_key,
                mode=self._mode,
                called_at=called,
                success=success,
                http_status=status,
                error_type=kind,
                result_code=None,
                duration_ms=int((time.monotonic() - started) * 1000),
            ),
            self._recorder,
        )

    # ---------- 더위 강도 등급 ----------

    async def get_context(self, region: Region) -> RegionContext | None:
        if not self._configured or region.lon is None or region.lat is None:
            return None
        try:
            async with asyncio.timeout(self._request_timeout_s):
                return await self._get_context(region)
        except (TimeoutError, CacheBusy, DailyLimitExceeded, SQLAlchemyError):
            return None

    async def get_home_context(
        self, region: Region, lon: float, lat: float
    ) -> RegionContext | None:
        """가구 위치 주변의 더위 강도 등급 요약 (D-035).

        lon/lat 은 호출하는 쪽이 이미 뭉갠(반올림한) 좌표다. 같은 칸의 가구는 캐시를 함께 쓴다.
        호출 기록에는 좌표를 남기지 않는다(가구 위치가 기록에 쌓이지 않게).
        """
        if not self._configured:
            return None
        try:
            async with asyncio.timeout(self._request_timeout_s):
                return await self._summarize(
                    ("home", round(lon, 5), round(lat, 5), self._home_grid, self._home_delta),
                    region,
                    lon,
                    lat,
                    self._home_grid,
                    self._home_delta,
                    f"home:{region.dong_code}",
                )
        except (TimeoutError, CacheBusy, DailyLimitExceeded, SQLAlchemyError):
            return None

    async def _get_context(self, region: Region) -> RegionContext | None:
        return await self._summarize(
            (region.dong_code, self._grid, self._delta),
            region,
            region.lon,
            region.lat,
            self._grid,
            self._delta,
            None,
        )

    async def _summarize(self, key, region, lon, lat, grid, delta, log_key):
        async with self._heat_cache.lock(key) as owner:
            cached = self._heat_cache.get(key)
            if cached is not None:
                return cached
            points = sample_points(lon, lat, grid, delta)
            results = await asyncio.gather(
                *(self._grade_at(x, y, region.dong_code, log_key) for x, y in points)
            )
            grades = [g for g in results if g is not None]
            nodata = len(results) - len(grades)
            if not grades:
                return None
            context = RegionContext(
                dong_code=region.dong_code,
                indicator=INDICATOR,
                layer_name=HEAT_LAYER,
                value=float(median(grades)),
                unit="등급(1~10)",
                base_year=None,  # [미확인] 기준 시점. 추측하지 않는다.
                direction="unconfirmed",  # [미확인] 10이 가장 더운지. D-025.
                source=SOURCE,
                fetched_at=datetime.now(UTC),
                sample_count=len(grades),
                nodata_count=nodata,
                summary_method="median",
                value_min=float(min(grades)),
                value_max=float(max(grades)),
            )
            self._heat_cache.set(key, context, owner)
            return context

    async def _grade_at(
        self, lon: float, lat: float, dong_code: str, log_key: str | None = None
    ) -> float | None:
        """한 지점의 GRAY_INDEX. 등급 범위(1~10) 밖이거나 실패하면 None.

        log_key 가 있으면 호출 기록에 좌표 대신 그 값을 남긴다(가구 위치 샘플링, D-035).
        """
        # vendor note 3: srsname/crs EPSG:4326 일 때 bbox 순서는 ymin,xmin,ymax,xmax (위도 먼저).
        pad = 1e-6
        bbox = f"{lat - pad},{lon - pad},{lat + pad},{lon + pad}"
        params = {
            "apiKey": self._key.get_secret_value(),
            "service": "WMS",
            "version": "1.3.0",
            "request": "GetFeatureInfo",
            "layers": HEAT_LAYER,
            "query_layers": HEAT_LAYER,
            "crs": "EPSG:4326",
            "bbox": bbox,
            "width": 1,
            "height": 1,
            "i": 0,
            "j": 0,
            "info_format": "application/json",
        }
        payload, _ = await self._call(
            "GetFeatureInfo", log_key or f"{dong_code}:{lon:.5f},{lat:.5f}", params
        )
        if payload is None:
            return None
        try:
            features = payload["features"]
            if not features:
                return None
            raw = features[0]["properties"]["GRAY_INDEX"]
        except (KeyError, IndexError, TypeError):
            return None
        try:
            value = float(raw)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(value) or not GRADE_MIN <= value <= GRADE_MAX:
            # 0과 NoData는 의미가 미확인이다. 등급으로 쓰지 않고 '값 없음'으로 센다.
            return None
        return value

    # ---------- 무더위쉼터 ----------

    async def get_shelters(self, region: Region, limit: int = 3) -> list[Shelter]:
        if not self._configured or region.lon is None or region.lat is None or limit < 1:
            return []
        try:
            async with asyncio.timeout(self._request_timeout_s):
                return await self._get_shelters(region, limit)
        except (TimeoutError, CacheBusy, DailyLimitExceeded, SQLAlchemyError):
            return []

    async def _get_shelters(self, region: Region, limit: int) -> list[Shelter]:
        key = (region.dong_code, self._shelter_radius)
        async with self._shelter_cache.lock(key) as owner:
            cached = self._shelter_cache.get(key)
            if cached is None:
                shelters = await self._fetch_shelters(region)
                if shelters is None:
                    return []
                cached = _ShelterList(items=shelters)
                self._shelter_cache.set(key, cached, owner)
        return cached.items[:limit]

    async def _fetch_shelters(self, region: Region) -> list[Shelter] | None:
        r = self._shelter_radius
        bbox = (
            f"{region.lat - r},{region.lon - r},{region.lat + r},{region.lon + r},"
            "urn:ogc:def:crs:EPSG::4326"
        )
        params = {
            "apiKey": self._key.get_secret_value(),
            "service": "WFS",
            "version": "1.1.0",
            "request": "GetFeature",
            "typeName": SHELTER_LAYER,
            "outputFormat": "application/json",
            "srsname": "EPSG:4326",
            "bbox": bbox,
            "maxfeatures": 200,  # [문서] 1~1000
        }
        payload, _ = await self._call(
            "GetFeature", f"shelter:{region.dong_code}", params, endpoint="wfs"
        )
        if payload is None:
            return None
        try:
            features = payload["features"]
        except (KeyError, TypeError):
            return None
        shelters = []
        for feature in features:
            try:
                props = feature["properties"]
            except (KeyError, TypeError):
                continue
            name = _text(props.get("rstar_nm"))
            if not name:
                continue
            lat, lon = self._coords(feature, props)
            distance = (
                haversine_km(region.lon, region.lat, lon, lat)
                if lat is not None and lon is not None
                else None
            )
            shelters.append(
                Shelter(
                    name=name,
                    road_address=_text(props.get("lctn_road_nm_addr")),
                    lotno_address=_text(props.get("lctn_lotno_addr")),
                    facility_type=_text(props.get("fclt_type_nm")),
                    aircon_count=_int(props.get("aircon_cnt")),
                    capacity=_int(props.get("actc_ppltn_cnt")),
                    night_open=_yn(props.get("nght_opn_yn")),
                    holiday_open=_yn(props.get("hldy_opn_yn")),
                    manager_name=_text(props.get("mng_inst_nm")),
                    manager_tel=_text(props.get("mng_inst_telno")),
                    lat=lat,
                    lon=lon,
                    distance_km=round(distance, 2) if distance is not None else None,
                    data_base_date=_text(props.get("data_crtr_ymd")),
                )
            )
        # 거리 미상은 뒤로 보낸다.
        shelters.sort(key=lambda s: (s.distance_km is None, s.distance_km or 0.0))
        return shelters

    @staticmethod
    def _coords(feature, props) -> tuple[float | None, float | None]:
        """geometry Point [lon, lat] (vendor note 3). 없으면 lat/lot 속성으로 보완."""
        try:
            lon, lat = feature["geometry"]["coordinates"][:2]
            lon, lat = float(lon), float(lat)
            if math.isfinite(lon) and math.isfinite(lat):
                return lat, lon
        except (KeyError, TypeError, ValueError, IndexError):
            pass
        try:
            lat, lon = float(props["lat"]), float(props["lot"])
        except (KeyError, TypeError, ValueError):
            return None, None
        return (lat, lon) if math.isfinite(lat) and math.isfinite(lon) else (None, None)

    # ---------- 공통 HTTP ----------

    async def _call(self, operation: str, cache_key: str, params: dict, endpoint: str = "wms"):
        """(payload, http_status). 실패는 (None, status)."""
        async with self._semaphore, self._heat_cache.call_slot(self._daily_call_limit):
            started = time.monotonic()
            called = datetime.now(UTC)
            status = None
            kind = None
            payload = None
            token = _private_call.set(True)
            try:
                async with asyncio.timeout(self._http_timeout_s):
                    response = await self._client.get(f"{self._url}/{endpoint}", params=params)
                status = response.status_code
                kind, payload = self._classify(response)
            except (httpx.RequestError, TimeoutError):
                kind = ProviderErrorType.UPSTREAM_UNAVAILABLE
            finally:
                _private_call.reset(token)
            self._record(operation, cache_key, called, started, payload is not None, status, kind)
            return payload, status

    @staticmethod
    def _classify(response: httpx.Response):
        """[실응답] 잘못된 키 → 403 {"statusCode":"E002"}. GetCapabilities 등 → 400 text/plain."""
        status = response.status_code
        if status == 403:
            return ProviderErrorType.KEY_INACTIVE, None
        if status >= 500:
            return ProviderErrorType.UPSTREAM_UNAVAILABLE, None
        if status >= 400:
            return ProviderErrorType.BAD_REQUEST, None
        body = response.text.lstrip()
        if not body.startswith(("{", "[")):
            # ExceptionReport(XML)나 "허용되지 않은 요청입니다."(text/plain)
            return ProviderErrorType.PARSE_ERROR, None
        try:
            payload = response.json()
        except ValueError:
            return ProviderErrorType.PARSE_ERROR, None
        if isinstance(payload, dict) and payload.get("statusCode"):
            return ProviderErrorType.ACCESS_DENIED, None
        return None, payload

    async def aclose(self) -> None:
        await self._client.aclose()
        self._heat_cache.close()
        self._shelter_cache.close()
