"""AirKorea adapters, using the supplied station v1.2 / air v1.4 guides.

PM grades: ver=1.3, pm10Grade1h/pm25Grade1h (never derive grades).
TM (QA E2): the dong's WGS84 lon/lat from the grid file is converted with pyproj to
EPSG:5181 (Korea 2000 / Central Belt = guide "TM좌표(중부원점)", see DECISIONS D-013) and
sent to getNearbyMsrstnList without ver. getTMStdrCrdnt name search is only the fallback
when a region has no coordinates (it returns nothing for e.g. 행궁동).
Names: strip whitespace only; never drop city/district or fuzzy-match a dong.
Choose the nearest candidate whose getMsrstnList.item explicitly contains both
PM10 and PM2.5. Unknown capabilities stop resolution (TODO: live verification).
"""

import asyncio
import logging
import math
import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta, timezone
from time import monotonic
from urllib.parse import quote, quote_plus
from xml.etree import ElementTree

import httpx
from pydantic import SecretStr
from pyproj import Transformer
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.db.models import DongStationMapping
from app.domain.enums import AIR_KEYS, EnvKey, Mode, ProviderErrorType, Quality
from app.domain.env import AirResult, EnvValue, ProviderError, StationRef
from app.domain.regions import Region

from .base import CallRecorder, ProviderCallRecord, null_recorder
from .cache import DailyLimitExceeded, DatabaseCache

AIR_OPERATION = "getMsrstnAcctoRltmMesureDnsty"
SOURCE = f"airkorea.{AIR_OPERATION}"
TM_EPSG = "EPSG:5181"
COORD_SYSTEM = f"{TM_EPSG} (pyproj from grid lon/lat)"
MAPPING_SOURCE = "pyproj/airkorea.getNearbyMsrstnList/getMsrstnList"
NAME_COORD_SYSTEM = "TM (AirKorea getTMStdrCrdnt)"
NAME_MAPPING_SOURCE = "airkorea.getTMStdrCrdnt/getNearbyMsrstnList/getMsrstnList"
_to_tm = Transformer.from_crs("EPSG:4326", TM_EPSG, always_xy=True)


def to_tm(lon: float, lat: float) -> tuple[float, float]:
    """WGS84 lon/lat -> AirKorea TM (중부원점) x, y in metres."""
    x, y = _to_tm.transform(lon, lat)
    if not (math.isfinite(x) and math.isfinite(y)):
        raise ValueError("coordinates outside the TM projection")
    return round(x, 3), round(y, 3)


KST = timezone(timedelta(hours=9))
FIELDS = {
    EnvKey.PM10: ("pm10Value", "pm10Flag", "㎍/㎥"),
    EnvKey.PM25: ("pm25Value", "pm25Flag", "㎍/㎥"),
    EnvKey.PM10_GRADE: ("pm10Grade1h", "pm10Flag", "grade"),
    EnvKey.PM25_GRADE: ("pm25Grade1h", "pm25Flag", "grade"),
}


class _QueryFilter(logging.Filter):
    """httpx INFO logs include request URLs; redact before any handler sees them."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = re.sub(r"(?i)(serviceKey=)[^&\s\"'<>]+", r"\1[REDACTED]", record.getMessage())
        record.args = ()
        return True


# No secret values are retained by the filter. Keep it installed across client lifetimes.
_query_filter = _QueryFilter()
logging.getLogger("httpx").addFilter(_query_filter)


class _Failure(Exception):
    def __init__(
        self,
        kind: ProviderErrorType,
        message: str,
        code: str | None = None,
        status: int | None = None,
    ):
        super().__init__(message)  # Only static/local messages, never upstream bodies or URLs.
        self.kind, self.message, self.code, self.status = kind, message, code, status


def _code_type(code: str) -> ProviderErrorType:
    if code in {"30", "31", "32"}:
        return ProviderErrorType.KEY_INACTIVE
    if code == "20":
        return ProviderErrorType.ACCESS_DENIED
    if code == "22":
        return ProviderErrorType.QUOTA_EXCEEDED
    if code in {"10", "11", "12"}:
        return ProviderErrorType.BAD_REQUEST
    if code == "03":
        return ProviderErrorType.NO_DATA
    if code in {"01", "02", "04", "05"}:
        return ProviderErrorType.UPSTREAM_UNAVAILABLE
    return ProviderErrorType.PARSE_ERROR


def _parse_data_time(raw: str) -> datetime:
    """dataTime is KST "YYYY-MM-DD HH:MM"; hour-ending "24:00" means next day 00:00."""
    day, _, clock = raw.strip().partition(" ")
    if clock == "24:00":
        base = datetime.strptime(day, "%Y-%m-%d") + timedelta(days=1)
    else:
        base = datetime.strptime(raw.strip(), "%Y-%m-%d %H:%M")
    return base.replace(tzinfo=KST).astimezone(UTC)


def _name(value: object) -> str:
    return "".join(str(value or "").split())


def _number(value: object) -> float:
    if isinstance(value, bool):
        raise ValueError("boolean is not a measurement")
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("non-finite measurement")
    return result


def _body(response: httpx.Response) -> tuple[dict, str]:
    """Parse JSON plus portal XML errors; discard untrusted result messages."""
    try:
        if response.text.lstrip().startswith("<"):
            root = ElementTree.fromstring(response.content)
            code = root.findtext(".//returnReasonCode") or root.findtext(".//resultCode")
            # Read the portal field but do not expose potentially echoed credentials.
            root.findtext(".//returnAuthMsg")
            body = None
        else:
            payload = response.json()["response"]
            code = payload["header"]["resultCode"]
            body = payload.get("body")
        code = str(code).strip().zfill(2)
        if not re.fullmatch(r"\d{2}", code):
            raise ValueError("invalid result code")
    except (ValueError, KeyError, TypeError, AttributeError, ElementTree.ParseError):
        kind = (
            ProviderErrorType.UPSTREAM_UNAVAILABLE
            if response.status_code >= 500
            else ProviderErrorType.PARSE_ERROR
        )
        raise _Failure(kind, "invalid upstream response", status=response.status_code) from None
    if code != "00":
        raise _Failure(_code_type(code), "upstream result code", code, response.status_code)
    if response.status_code >= 500:
        raise _Failure(
            ProviderErrorType.UPSTREAM_UNAVAILABLE,
            "upstream HTTP failure",
            code,
            response.status_code,
        )
    if response.status_code >= 400 or not isinstance(body, dict):
        raise _Failure(
            ProviderErrorType.PARSE_ERROR, "invalid response body", code, response.status_code
        )
    items = body.get("items")
    if items is None:
        items = []
    if not isinstance(items, list) or any(not isinstance(item, dict) for item in items):
        raise _Failure(ProviderErrorType.PARSE_ERROR, "invalid items", code, response.status_code)
    body["items"] = items
    return body, code


class AirKoreaProvider:
    def __init__(
        self,
        service_key: SecretStr | None,
        *,
        session_factory: Callable[[], Session],
        mode: Mode = Mode.LIVE,
        timeout_s: float = 5.0,
        max_retries: int = 1,
        request_timeout_s: float = 20.0,
        daily_call_limit: int = 400,
        recorder: CallRecorder = null_recorder,
        base_url: str | None = None,
    ) -> None:
        # The application injects Settings.airkorea_service_key, loaded only from server env.
        self._key = service_key
        self._sessions = session_factory
        self._mode = mode
        self._recorder = recorder
        self._base_url = (base_url or "https://apis.data.go.kr/B552584").rstrip("/")
        self._http_timeout_s = timeout_s
        self._client = httpx.AsyncClient(timeout=timeout_s, follow_redirects=False)
        self._cache = DatabaseCache(session_factory, "airkorea", mode, AirResult)
        self._max_retries = max_retries
        self._request_timeout_s = request_timeout_s
        self._daily_call_limit = daily_call_limit

    async def _request(self, operation: str, params: dict, cache_key: str) -> dict:
        service = "ArpltnInforInqireSvc" if operation == AIR_OPERATION else "MsrstnInfoInqireSvc"
        for attempt in range(self._max_retries + 1):
            async with self._cache.call_slot(self._daily_call_limit):
                started = monotonic()
                called_at = datetime.now(UTC)
                failure = None
                status = None
                code = None
                try:
                    async with asyncio.timeout(self._http_timeout_s):
                        response = await self._client.get(
                            f"{self._base_url}/{service}/{operation}",
                            params={
                                **params,
                                "returnType": "json",
                                "serviceKey": self._key.get_secret_value(),
                            },
                        )
                    status = response.status_code
                    body, code = _body(response)
                except (
                    httpx.TimeoutException,
                    httpx.NetworkError,
                    httpx.RemoteProtocolError,
                    TimeoutError,
                ):
                    failure = _Failure(ProviderErrorType.UPSTREAM_UNAVAILABLE, "transport failure")
                except httpx.RequestError:
                    failure = _Failure(
                        ProviderErrorType.PARSE_ERROR, "non-transient request failure"
                    )
                except _Failure as exc:
                    failure = exc
                    code = exc.code
                self._cache.record(
                    ProviderCallRecord(
                        provider="airkorea",
                        operation=operation,
                        cache_key=cache_key,
                        mode=self._mode,
                        called_at=called_at,
                        success=failure is None,
                        http_status=status,
                        error_type=failure.kind if failure else None,
                        result_code=code,
                        duration_ms=int((monotonic() - started) * 1000),
                    ),
                    self._recorder,
                )
            if failure is None:
                return body
            if (
                failure.kind != ProviderErrorType.UPSTREAM_UNAVAILABLE
                or attempt == self._max_retries
            ):
                raise failure
            await asyncio.sleep(0.1 * (2**attempt))
        raise AssertionError("unreachable")

    async def _list(self, operation: str, params: dict, cache_key: str) -> list[dict]:
        items = []
        # Both paginated station operations document totalCount/pageNo/numOfRows.
        for page in range(1, 11):
            body = await self._request(
                operation, {**params, "numOfRows": 100, "pageNo": page}, cache_key
            )
            chunk = body["items"]
            try:
                total = int(body["totalCount"])
                if total < 0:
                    raise ValueError
            except (KeyError, TypeError, ValueError):
                raise _Failure(ProviderErrorType.PARSE_ERROR, "invalid totalCount") from None
            items.extend(chunk)
            if len(items) >= total:
                return items
            if not chunk:
                break
        raise _Failure(ProviderErrorType.PARSE_ERROR, "incomplete station list")

    def _stored_station(self, region: Region) -> StationRef | None:
        with self._sessions() as session:
            row = session.get(DongStationMapping, region.dong_code)
            if row is None:
                return None
            if row.mode != self._mode:
                # The current schema has dong_code alone as PK. Never overwrite another mode.
                raise _Failure(ProviderErrorType.NO_DATA, "mapping mode conflict")
            return StationRef(
                station_name=row.station_name,
                addr=row.station_addr,
                distance_km=row.distance_km,
                mapping_source=row.source,
                coord_system=row.coord_system,
            )

    async def _tm_by_name(self, region: Region) -> tuple[float, float]:
        """Fallback for regions without lon/lat: exact 시도·시군구·읍면동 name match only."""
        rows = await self._list(
            "getTMStdrCrdnt", {"umdName": region.eupmyeondong}, region.dong_code
        )
        matches = [
            r
            for r in rows
            if (_name(r.get("sidoName")), _name(r.get("sggName")), _name(r.get("umdName")))
            == (_name(region.sido), _name(region.sigungu), _name(region.eupmyeondong))
        ]
        if len(matches) != 1:
            if matches:
                raise _Failure(ProviderErrorType.NO_DATA, "ambiguous TM region")
            raise _Failure(ProviderErrorType.STATION_NOT_FOUND, "TM region not found")
        try:
            return _number(matches[0]["tmX"]), _number(matches[0]["tmY"])
        except (KeyError, TypeError, ValueError):
            raise _Failure(ProviderErrorType.PARSE_ERROR, "invalid TM coordinates") from None

    async def _station(self, region: Region, now: datetime) -> StationRef:
        async with self._cache.lock(f"mapping:{region.dong_code}"):
            stored = self._stored_station(region)
            if stored:
                return stored
            if region.lon is not None and region.lat is not None:
                try:
                    x, y = to_tm(region.lon, region.lat)
                except ValueError:
                    raise _Failure(
                        ProviderErrorType.STATION_NOT_FOUND, "invalid coordinates"
                    ) from None
                coord_system, mapping_source = COORD_SYSTEM, MAPPING_SOURCE
            else:
                x, y = await self._tm_by_name(region)
                coord_system, mapping_source = NAME_COORD_SYSTEM, NAME_MAPPING_SOURCE
            body = await self._request(
                "getNearbyMsrstnList", {"tmX": x, "tmY": y}, region.dong_code
            )
            try:
                candidates = sorted(body["items"], key=lambda r: _number(r["tm"]))
                if any(
                    _number(c["tm"]) < 0
                    or not isinstance(c.get("stationName"), str)
                    or not c["stationName"].strip()
                    or (c.get("addr") is not None and not isinstance(c["addr"], str))
                    for c in candidates
                ):
                    raise ValueError
            except (KeyError, TypeError, ValueError):
                raise _Failure(ProviderErrorType.PARSE_ERROR, "invalid nearby station") from None
            for candidate in candidates:
                name = candidate["stationName"]
                details = await self._list("getMsrstnList", {"stationName": name}, name)
                exact = [d for d in details if d.get("stationName") == name]
                if len(exact) != 1 or not isinstance(exact[0].get("item"), str):
                    raise _Failure(ProviderErrorType.NO_DATA, "station capabilities unconfirmed")
                measured = {_name(item).upper() for item in exact[0]["item"].split(",")}
                if not {"PM10", "PM2.5"}.issubset(measured):
                    continue
                station = StationRef(
                    station_name=name,
                    addr=candidate.get("addr"),
                    distance_km=_number(candidate["tm"]),
                    mapping_source=mapping_source,
                    coord_system=coord_system,
                )
                try:
                    with self._sessions() as session:
                        session.add(
                            DongStationMapping(
                                dong_code=region.dong_code,
                                mode=self._mode,
                                station_name=name,
                                station_addr=station.addr,
                                distance_km=station.distance_km,
                                tm_x=x,
                                tm_y=y,
                                coord_system=coord_system,
                                source=mapping_source,
                                resolved_at=now,
                            )
                        )
                        session.commit()
                except IntegrityError:
                    stored = self._stored_station(region)
                    if stored:
                        return stored
                    raise
                return station
            raise _Failure(
                ProviderErrorType.STATION_NOT_FOUND, "no nearby station providing both PM items"
            )

    async def _air(self, station: StationRef) -> AirResult:
        body = await self._request(
            AIR_OPERATION,
            {
                "stationName": station.station_name,
                "dataTerm": "DAILY",
                "numOfRows": 1,
                "pageNo": 1,
                "ver": "1.3",
            },
            station.station_name,
        )
        fetched_at = datetime.now(UTC)
        if not body["items"]:
            raise _Failure(ProviderErrorType.NO_DATA, "no air observations")
        item = body["items"][0]
        try:
            observed = _parse_data_time(item["dataTime"])
        except (KeyError, TypeError, ValueError):
            raise _Failure(ProviderErrorType.PARSE_ERROR, "invalid dataTime") from None
        values = {}
        for key, (field, flag_field, unit) in FIELDS.items():
            raw = item.get(field)
            flag = item.get(flag_field)
            note = str(flag) if flag else None
            # Never allow a reflected credential or URL into notes.
            if note and (
                self._key.get_secret_value() in note
                or quote(self._key.get_secret_value(), safe="") in note
                or quote_plus(self._key.get_secret_value()) in note
                or "servicekey=" in note.lower()
                or "://" in note
            ):
                note = "upstream flag redacted"
            try:
                value = _number(raw)
                if value < 0 or (unit == "grade" and value not in {1, 2, 3, 4}):
                    raise ValueError
            except (TypeError, ValueError):
                values[key] = EnvValue.missing(
                    key,
                    unit,
                    SOURCE,
                    self._mode,
                    fetched_at,
                    observed,
                    note or "missing or invalid field",
                )
                continue
            values[key] = EnvValue(
                key=key,
                value=value,
                unit=unit,
                source=SOURCE,
                observed_at=observed,
                fetched_at=fetched_at,
                mode=self._mode,
                quality=Quality.SUSPECT if note else Quality.VALID,
                note=note,
            )
        return AirResult(values=values, station=station)

    async def get_current(self, region: Region, now: datetime) -> AirResult:
        station = None
        try:
            if self._key is None or not self._key.get_secret_value().strip():
                raise _Failure(ProviderErrorType.NOT_CONFIGURED, "service key not configured")
            async with asyncio.timeout(self._request_timeout_s):
                station = await self._station(region, now)
                result, hit = await self._cache.get_or_load(
                    station.station_name, lambda: self._air(station)
                )
            # Mapping distance belongs to this dong, not to the first cache-populating dong.
            return result.model_copy(deep=True, update={"cache_hit": hit, "station": station})
        except DailyLimitExceeded:
            failure = _Failure(ProviderErrorType.QUOTA_EXCEEDED, "daily call limit reached")
        except TimeoutError:
            failure = _Failure(ProviderErrorType.UPSTREAM_UNAVAILABLE, "provider deadline exceeded")
        except SQLAlchemyError:
            failure = _Failure(ProviderErrorType.UPSTREAM_UNAVAILABLE, "mapping storage failure")
        except _Failure as exc:
            failure = exc
        fetched_at = datetime.now(UTC)
        return AirResult(
            values={
                key: EnvValue.missing(key, FIELDS[key][2], SOURCE, self._mode, fetched_at)
                for key in AIR_KEYS
            },
            station=station,
            error=ProviderError(
                provider="airkorea",
                error_type=failure.kind,
                result_code=failure.code,
                result_msg=failure.message,
                http_status=failure.status,
                occurred_at=fetched_at,
            ),
        )

    async def aclose(self) -> None:
        await self._client.aclose()
        self._cache.close()
