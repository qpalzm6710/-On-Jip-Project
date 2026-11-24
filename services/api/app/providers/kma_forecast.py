"""기상청 초단기예보(getUltraSrtFcst) 어댑터 (DECISIONS D-032).

근거: docs/vendor/단기예보조회서비스_API활용가이드_261019.txt 의 [초단기예보조회] 명세.
  - 요청: base_date, base_time(30분 단위, 매시각 45분 이후 호출), nx, ny
  - 응답 항목: baseDate, baseTime, category, fcstDate, fcstTime, fcstValue, nx, ny
  - 사용 category: T1H(기온), REH(습도), PTY(강수형태), WSD(풍속). 초단기실황과 같은 코드다.
  - SKY(하늘상태 코드: 맑음 1, 구름많음 3, 흐림 4)는 실내온도 추정의 운량 입력으로만 쓴다(D-051).
RN1(강수량, 범주 문자열)·POP·LGT 는 쓰지 않는다.

TODO(확인 필요): 이 환경에는 실제 키가 없어 **실제 응답으로는 확인하지 못했다**(AGENTS.md 9).
명세의 필드명만 썼고, 실제 응답이 명세와 다르면 parse_error 로 떨어져 예보 없이 동작한다.
키가 있는 환경에서 한 번 호출해 data/fixtures/kma/ 의 예시와 대조해야 한다.

실황 어댑터(kma.py)와 같은 원칙이다: 실패·빈 값은 missing, 가짜 값 없음, 키는 로그에 남기지 않음.
"""

import asyncio
import math
import time
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta

import httpx
from pydantic import SecretStr
from sqlalchemy.exc import SQLAlchemyError

from app.domain.enums import Mode, ProviderErrorType, Quality
from app.domain.env import ForecastHour, ForecastResult, GridRef, ProviderError
from app.domain.regions import Region

from .base import CallRecorder, ProviderCallRecord, null_recorder
from .cache import CacheBusy, DailyLimitExceeded, DatabaseCache
from .kma import BASE_URL, ERROR_CODES, KST, PTY_CODES, _code, _private_call

SOURCE = "kma.getUltraSrtFcst"
OPERATION = "getUltraSrtFcst"
FIELDS = {"T1H": "temp_c", "REH": "humidity_pct", "PTY": "pty", "WSD": "wind_ms", "SKY": "sky"}
SKY_CODES = (1.0, 3.0, 4.0)


def forecast_base_time(now: datetime, available_after_min: int) -> datetime:
    """지금 받을 수 있는 가장 최근 발표 시각(KST, 매시 30분).

    명세: base_time 은 30분 단위이고 '매시각 45분 이후 호출'이다. 즉 HH30 발표분은 HH45부터
    받을 수 있으므로 available_after_min(기본 15분)만큼 물러선 뒤 가장 가까운 HH30 으로 내린다.
    """
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    at = now.astimezone(KST) - timedelta(minutes=available_after_min)
    if at.minute < 30:
        at -= timedelta(hours=1)
    return at.replace(minute=30, second=0, microsecond=0)


def _number(raw: object) -> float | None:
    """명세의 결측 표기(빈 값, '-', ±900 이상)는 None. 숫자가 아니어도 None."""
    if raw is None or str(raw).strip() in ("", "-"):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) and abs(value) < 900 else None


def _checked(field: str, value: float | None) -> float | None:
    """물리적으로 있을 수 없는 값은 쓰지 않는다(그럴듯한 값으로 고치지 않는다)."""
    if value is None:
        return None
    ok = {
        "temp_c": value >= -273.15,
        "humidity_pct": 0 <= value <= 100,
        "pty": value in PTY_CODES,
        "wind_ms": value >= 0,
        "sky": value in SKY_CODES,
    }[field]
    return value if ok else None


class KmaForecastProvider:
    def __init__(
        self,
        service_key: SecretStr | None,
        *,
        mode: Mode = Mode.LIVE,
        available_after_min: int = 15,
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
        self._url = (base_url or BASE_URL).rstrip("/") + "/" + OPERATION
        self._http_timeout_s = timeout_s
        self._client = httpx.AsyncClient(timeout=timeout_s, follow_redirects=False)
        # 실황과 같은 provider 이름("kma")을 써서 하루 호출 한도를 함께 센다.
        self._cache = DatabaseCache(session_factory, "kma", mode, ForecastResult)
        self._max_retries = max_retries
        self._request_timeout_s = request_timeout_s
        self._daily_call_limit = daily_call_limit or None

    def _empty(self, region: Region, base: datetime, fetched: datetime) -> ForecastResult:
        return ForecastResult.missing(
            SOURCE,
            self._mode,
            fetched,
            grid=GridRef(nx=region.nx, ny=region.ny),
            base_time_kst=base.strftime("%Y%m%d %H%M"),
        )

    @staticmethod
    def _failure(
        result: ForecastResult,
        kind: ProviderErrorType,
        code: str | None = None,
        status: int | None = None,
    ) -> ForecastResult:
        result.hours = []
        result.issued_at = None
        result.quality = Quality.MISSING
        result.error = ProviderError(
            provider="kma",
            error_type=kind,
            result_code=code,
            result_msg=kind.value,
            http_status=status,
            occurred_at=result.fetched_at,
        )
        return result

    def _parse(self, response: httpx.Response, result: ForecastResult) -> ForecastResult:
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
            issued = None
            hours: dict[datetime, dict[str, float | None]] = {}
            for item in items:
                category = item["category"]
                if category not in FIELDS:
                    continue
                if (int(item["nx"]), int(item["ny"])) != (result.grid.nx, result.grid.ny):
                    raise ValueError
                base = datetime.strptime(
                    str(item["baseDate"]) + str(item["baseTime"]), "%Y%m%d%H%M"
                ).replace(tzinfo=KST)
                if issued is not None and base != issued:
                    raise ValueError  # 한 응답에 발표 시각이 섞여 있으면 믿지 않는다
                issued = base
                valid_at = (
                    datetime.strptime(str(item["fcstDate"]) + str(item["fcstTime"]), "%Y%m%d%H%M")
                    .replace(tzinfo=KST)
                    .astimezone(UTC)
                )
                slot = hours.setdefault(valid_at, {})
                field = FIELDS[category]
                if field in slot:
                    raise ValueError  # 같은 시각·항목이 두 번 오면 어느 쪽인지 알 수 없다
                slot[field] = _checked(field, _number(item.get("fcstValue")))
            kept = [
                ForecastHour(valid_at=at, **values)
                for at, values in sorted(hours.items())
                if any(v is not None for v in values.values())
            ]
            if issued is None or not kept:
                return self._failure(result, ProviderErrorType.NO_DATA, code, status)
            result.hours = kept
            result.issued_at = issued.astimezone(UTC)
            result.quality = Quality.VALID
            return result
        except (ValueError, KeyError, TypeError, AttributeError, OverflowError, ET.ParseError):
            return self._failure(result, ProviderErrorType.PARSE_ERROR, status=status)

    async def get_forecast(self, region: Region, now: datetime) -> ForecastResult:
        try:
            async with asyncio.timeout(self._request_timeout_s):
                return await self._get_forecast(region, now)
        except DailyLimitExceeded:
            kind = ProviderErrorType.QUOTA_EXCEEDED
        except (TimeoutError, CacheBusy, SQLAlchemyError):
            kind = ProviderErrorType.UPSTREAM_UNAVAILABLE
        base = forecast_base_time(now, self._delay)
        return self._failure(self._empty(region, base, datetime.now(UTC)), kind)

    async def _get_forecast(self, region: Region, now: datetime) -> ForecastResult:
        base = forecast_base_time(now, self._delay)
        date, hhmm = base.strftime("%Y%m%d"), base.strftime("%H%M")
        key = ("fcst", region.nx, region.ny, date, hhmm)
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
                                    "base_time": hhmm,
                                    "nx": region.nx,
                                    "ny": region.ny,
                                },
                            )
                        status = response.status_code
                        result = self._parse(response, self._empty(region, base, datetime.now(UTC)))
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
                            operation=OPERATION,
                            cache_key=f"{region.nx},{region.ny},{date} {hhmm}",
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
