"""KMA portal adapter, based on vendor guide 261019.

Portal endpoint: https://www.data.go.kr/data/15084084/openapi.do.
The attached guide mixes API Hub/authKey examples and portal/serviceKey tables.
TODO: verify JSON envelope and XML authentication failures with a real portal key.
Freshness belongs to context.builder (RulesConfig), including cached values.
"""

import asyncio
import logging
import math
import time
import xml.etree.ElementTree as ET
from contextvars import ContextVar
from datetime import UTC, datetime, timedelta, timezone

import httpx
from pydantic import SecretStr
from sqlalchemy.exc import SQLAlchemyError

from app.domain.enums import WEATHER_KEYS, EnvKey, Mode, ProviderErrorType, Quality
from app.domain.env import EnvValue, GridRef, ProviderError, WeatherResult
from app.domain.regions import Region

from .base import CallRecorder, ProviderCallRecord, null_recorder
from .cache import CacheBusy, DailyLimitExceeded, DatabaseCache

KST = timezone(timedelta(hours=9))
SOURCE = "kma.getUltraSrtNcst"
BASE_URL = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0"
CATEGORIES = {
    "T1H": (EnvKey.TEMP_C, "℃"),
    "REH": (EnvKey.HUMIDITY_PCT, "%"),
    "PTY": (EnvKey.PTY, "code"),
    "WSD": (EnvKey.WIND_MS, "m/s"),
}
UNITS = dict(CATEGORIES.values())
# Guide: none, rain, rain/snow, snow, shower, drops, drops/flurries, flurries.
PTY_CODES = frozenset(range(8))
ERROR_CODES = {
    **dict.fromkeys(("01", "02", "04", "05"), ProviderErrorType.UPSTREAM_UNAVAILABLE),
    **dict.fromkeys(("10", "11", "12"), ProviderErrorType.BAD_REQUEST),
    **dict.fromkeys(("30", "31", "32"), ProviderErrorType.KEY_INACTIVE),
    "03": ProviderErrorType.NO_DATA,
    "20": ProviderErrorType.ACCESS_DENIED,
    "21": ProviderErrorType.KEY_INACTIVE,
    "22": ProviderErrorType.QUOTA_EXCEEDED,
    "33": ProviderErrorType.ACCESS_DENIED,
    "99": ProviderErrorType.UNKNOWN,
}
_private_call = ContextVar("kma_private_call", default=False)


class _PrivateCallFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        # HTTPX logs entire URLs at INFO. Suppress only this task's KMA requests.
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


def _base_time(now: datetime, available_after_min: int) -> tuple[str, str]:
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    base = (now.astimezone(KST) - timedelta(minutes=available_after_min)).replace(
        minute=0, second=0, microsecond=0
    )
    return base.strftime("%Y%m%d"), base.strftime("%H%M")


def _code(raw: object) -> str | None:
    # Never echo arbitrary upstream codes, which could reflect credentials.
    text = str(raw).strip()
    return text.zfill(2) if text.isascii() and text.isdigit() and len(text) <= 2 else None


class KmaWeatherProvider:
    def __init__(
        self,
        service_key: SecretStr | None,
        *,
        mode: Mode = Mode.LIVE,
        available_after_min: int = 10,
        timeout_s: float = 5.0,
        max_retries: int = 1,
        request_timeout_s: float = 20.0,
        daily_call_limit: int = 0,
        session_factory=None,
        recorder: CallRecorder = null_recorder,
        base_url: str | None = None,
    ) -> None:
        if not 0 <= available_after_min < 60:
            raise ValueError("available_after_min must be between 0 and 59")
        self._key = service_key
        self._mode = mode
        self._delay = available_after_min
        self._recorder = recorder
        self._url = (base_url or BASE_URL).rstrip("/") + "/getUltraSrtNcst"
        self._http_timeout_s = timeout_s
        self._client = httpx.AsyncClient(timeout=timeout_s, follow_redirects=False)
        self._cache = DatabaseCache(session_factory, "kma", mode, WeatherResult)
        self._max_retries = max_retries
        self._request_timeout_s = request_timeout_s
        self._daily_call_limit = daily_call_limit or None
        if service_key and "%" in service_key.get_secret_value():
            logging.getLogger(__name__).warning("KMA key appears encoded; supply a Decoding key")

    def _empty(self, region: Region, base: str, fetched: datetime) -> WeatherResult:
        return WeatherResult(
            values={
                k: EnvValue.missing(k, UNITS[k], SOURCE, self._mode, fetched) for k in WEATHER_KEYS
            },
            grid=GridRef(nx=region.nx, ny=region.ny),
            base_time_kst=base,
        )

    @staticmethod
    def _failure(
        result: WeatherResult,
        kind: ProviderErrorType,
        code: str | None = None,
        status: int | None = None,
    ) -> WeatherResult:
        result.error = ProviderError(
            provider="kma",
            error_type=kind,
            result_code=code,
            result_msg=kind.value,
            http_status=status,
            occurred_at=next(iter(result.values.values())).fetched_at,
        )
        return result

    def _parse(self, response: httpx.Response, result: WeatherResult) -> WeatherResult:
        status = response.status_code
        if status >= 500:
            return self._failure(result, ProviderErrorType.UPSTREAM_UNAVAILABLE, status=status)
        try:
            if response.text.lstrip().startswith("<"):
                root = ET.fromstring(response.content)
                fields = {e.tag.rsplit("}", 1)[-1]: e.text for e in root.iter()}
                code = _code(fields.get("returnReasonCode", fields.get("resultCode")))
                if code is None or code == "00":
                    raise ValueError
                return self._failure(
                    result, ERROR_CODES.get(code, ProviderErrorType.UNKNOWN), code, status
                )
            payload = response.json()["response"]
            code = _code(payload["header"]["resultCode"])
            if code is None:
                raise ValueError
            if code != "00":
                return self._failure(
                    result, ERROR_CODES.get(code, ProviderErrorType.UNKNOWN), code, status
                )
            if status >= 400:
                return self._failure(result, ProviderErrorType.BAD_REQUEST, code, status)
            items = payload["body"]["items"]
            if items in (None, "", {}):
                items = []
            elif isinstance(items, dict):
                items = items["item"]
            else:
                raise ValueError
            if isinstance(items, dict):
                items = [items]
            if not isinstance(items, list):
                raise ValueError
            if not items:
                return self._failure(result, ProviderErrorType.NO_DATA, code, status)
            values = dict(result.values)
            seen = set()
            for item in items:
                category = item["category"]
                if category not in CATEGORIES:
                    continue
                if category in seen:
                    raise ValueError
                seen.add(category)
                if (int(item["nx"]), int(item["ny"])) != (result.grid.nx, result.grid.ny):
                    raise ValueError
                key, unit = CATEGORIES[category]
                observed = (
                    datetime.strptime(str(item["baseDate"]) + str(item["baseTime"]), "%Y%m%d%H%M")
                    .replace(tzinfo=KST)
                    .astimezone(UTC)
                )
                raw = item.get("obsrValue")
                fetched = values[key].fetched_at
                if raw is None or str(raw).strip() in ("", "-"):
                    values[key] = EnvValue.missing(key, unit, SOURCE, self._mode, fetched, observed)
                    continue
                value = float(raw)
                if not math.isfinite(value) or abs(value) >= 900:
                    values[key] = EnvValue.missing(
                        key,
                        unit,
                        SOURCE,
                        self._mode,
                        fetched,
                        observed,
                        note="Non-finite or guide missing sentinel (>=900 or <=-900)",
                    )
                    continue
                note = None
                if key == EnvKey.HUMIDITY_PCT and not 0 <= value <= 100:
                    note = "Relative humidity must be between 0 and 100 percent"
                elif key == EnvKey.WIND_MS and value < 0:
                    note = "Wind speed magnitude must be nonnegative"
                elif key == EnvKey.PTY and value not in PTY_CODES:
                    note = "PTY must be an integer code 0..7 (guide 261019)"
                elif key == EnvKey.TEMP_C and value < -273.15:
                    note = "Temperature is below absolute zero in Celsius"
                values[key] = EnvValue(
                    key=key,
                    value=value,
                    unit=unit,
                    source=SOURCE,
                    observed_at=observed,
                    fetched_at=fetched,
                    quality=Quality.SUSPECT if note else Quality.VALID,
                    mode=self._mode,
                    note=note,
                )
            result.values = values
            if not seen or all(v.quality == Quality.MISSING for v in values.values()):
                return self._failure(result, ProviderErrorType.NO_DATA, code, status)
            return result
        except (ValueError, KeyError, TypeError, AttributeError, OverflowError, ET.ParseError):
            return self._failure(result, ProviderErrorType.PARSE_ERROR, status=status)

    async def get_current(self, region: Region, now: datetime) -> WeatherResult:
        try:
            async with asyncio.timeout(self._request_timeout_s):
                return await self._get_current(region, now)
        except DailyLimitExceeded:
            kind = ProviderErrorType.QUOTA_EXCEEDED
        except (TimeoutError, CacheBusy, SQLAlchemyError):
            kind = ProviderErrorType.UPSTREAM_UNAVAILABLE
        date, hour = _base_time(now, self._delay)
        return self._failure(self._empty(region, f"{date} {hour}", datetime.now(UTC)), kind)

    async def _get_current(self, region: Region, now: datetime) -> WeatherResult:
        date, hour = _base_time(now, self._delay)
        base = f"{date} {hour}"
        key = (region.nx, region.ny, date, hour)
        if not self._key or not self._key.get_secret_value().strip():
            return self._failure(
                self._empty(region, base, datetime.now(UTC)), ProviderErrorType.NOT_CONFIGURED
            )
        async with self._cache.lock(key) as owner:
            cached = self._cache.get(key)
            if cached is not None:
                return cached.model_copy(deep=True, update={"cache_hit": True})
            for attempt in range(self._max_retries + 1):
                async with self._cache.call_slot(self._daily_call_limit):
                    started = time.monotonic()
                    called = datetime.now(UTC)
                    status = None
                    token = _private_call.set(True)
                    try:
                        async with asyncio.timeout(self._http_timeout_s):
                            response = await self._client.get(
                                self._url,
                                params={
                                    "serviceKey": self._key.get_secret_value(),
                                    "pageNo": 1,
                                    "numOfRows": 1000,
                                    "dataType": "JSON",
                                    "base_date": date,
                                    "base_time": hour,
                                    "nx": region.nx,
                                    "ny": region.ny,
                                },
                            )
                        fetched = datetime.now(UTC)
                        status = response.status_code
                        result = self._parse(response, self._empty(region, base, fetched))
                    except (httpx.RequestError, TimeoutError):
                        result = self._failure(
                            self._empty(region, base, datetime.now(UTC)),
                            ProviderErrorType.UPSTREAM_UNAVAILABLE,
                        )
                    finally:
                        _private_call.reset(token)
                    self._cache.record(
                        ProviderCallRecord(
                            provider="kma",
                            operation="getUltraSrtNcst",
                            cache_key=f"{region.nx},{region.ny},{base}",
                            mode=self._mode,
                            called_at=called,
                            success=result.error is None,
                            http_status=status,
                            error_type=result.error.error_type if result.error else None,
                            result_code=result.error.result_code if result.error else "00",
                            duration_ms=int((time.monotonic() - started) * 1000),
                        ),
                        self._recorder,
                    )
                if result.error is None:
                    self._cache.set(key, result, owner)
                    return result
                if result.error.error_type != ProviderErrorType.UPSTREAM_UNAVAILABLE:
                    break
                if attempt < self._max_retries:
                    await asyncio.sleep(0.1 * (attempt + 1))
            return result

    async def aclose(self) -> None:
        await self._client.aclose()
        self._cache.close()
