"""Environment value / snapshot contracts. Master-owned contract.

Every environment value carries value, unit, source, observed_at, fetched_at, quality, mode.
All datetimes are timezone-aware UTC. Display conversion to Asia/Seoul happens at the edge.
"""

from datetime import UTC, datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from .enums import DataStatus, EnvKey, Mode, ProviderErrorType, Quality


def ensure_utc(v: datetime | None) -> datetime | None:
    if v is None:
        return None
    if v.tzinfo is None:
        raise ValueError("datetime must be timezone-aware")
    return v.astimezone(UTC)


UtcDatetime = Annotated[datetime, AfterValidator(ensure_utc)]


class EnvValue(BaseModel):
    model_config = ConfigDict(frozen=True)

    key: EnvKey
    value: float | None
    unit: str
    source: str  # e.g. "kma.getUltraSrtNcst", "airkorea.getMsrstnAcctoRltmMesureDnsty", "demo"
    observed_at: UtcDatetime | None  # provider observation/base time, never the request time
    fetched_at: UtcDatetime  # when we received it from the provider (kept on cache reads)
    quality: Quality
    mode: Mode
    note: str | None = None  # e.g. raw flag text, reason for missing/suspect

    @model_validator(mode="after")
    def _check_quality(self) -> "EnvValue":
        if self.quality == Quality.MISSING and self.value is not None:
            raise ValueError("missing values must have value=None")
        if self.quality in (Quality.VALID, Quality.STALE) and self.value is None:
            raise ValueError(f"{self.quality} values must carry a value")
        if self.quality == Quality.VALID and self.observed_at is None:
            raise ValueError("valid values need observed_at")
        return self

    @classmethod
    def missing(
        cls,
        key: EnvKey,
        unit: str,
        source: str,
        mode: Mode,
        fetched_at: datetime,
        observed_at: UtcDatetime | None = None,
        note: str | None = None,
    ) -> "EnvValue":
        return cls(
            key=key,
            value=None,
            unit=unit,
            source=source,
            observed_at=observed_at,
            fetched_at=fetched_at,
            quality=Quality.MISSING,
            mode=mode,
            note=note,
        )


class ProviderError(BaseModel):
    provider: str  # "kma" | "airkorea" | "ggclimate"
    error_type: ProviderErrorType
    result_code: str | None = None  # raw provider code e.g. "30"
    result_msg: str | None = None  # raw provider message e.g. SERVICE_KEY_IS_NOT_REGISTERED_ERROR
    http_status: int | None = None
    occurred_at: UtcDatetime


class GridRef(BaseModel):
    nx: int
    ny: int


class StationRef(BaseModel):
    station_name: str
    addr: str | None = None
    distance_km: float | None = None
    mapping_source: str  # how the dong->station mapping was obtained
    coord_system: str  # e.g. "TM (AirKorea getTMStdrCrdnt)"


class WeatherResult(BaseModel):
    values: dict[EnvKey, EnvValue]  # always contains every WEATHER_KEYS entry
    grid: GridRef | None
    base_time_kst: str | None = None  # "YYYYMMDD HHMM" requested base, for display/debug
    error: ProviderError | None = None
    cache_hit: bool = False


class AirResult(BaseModel):
    values: dict[EnvKey, EnvValue]  # always contains every AIR_KEYS entry
    station: StationRef | None
    error: ProviderError | None = None
    cache_hit: bool = False


class RegionContext(BaseModel):
    """Dong-level outdoor heat context (경기기후플랫폼). D-025.

    The raster is building-resolution, so one point never represents a dong (vendor note 4).
    `value` is a summary over `sample_count` sampled points; `nodata_count` counts points the
    raster had no grade for. Grade direction is unconfirmed upstream, so `direction` stays
    "unconfirmed" and the UI must show a '기준 확인 중(참고용)' badge.
    """

    dong_code: str
    indicator: str
    layer_name: str
    value: float | None
    unit: str | None
    base_year: str | None
    direction: str  # "higher_is_better" | "higher_is_worse" | "unconfirmed"
    source: str
    fetched_at: UtcDatetime
    # D-025 계약 확장: 다중 지점 샘플링 요약 근거
    sample_count: int = 0  # 등급을 얻은 지점 수
    nodata_count: int = 0  # 값이 없거나 등급 범위(1~10) 밖인 지점 수
    summary_method: str | None = None  # 예: "median"
    value_min: float | None = None
    value_max: float | None = None


class Shelter(BaseModel):
    """무더위쉼터 (경기기후플랫폼 WFS spggcee:swtr_rstar). D-025.

    Fields are limited to attributes confirmed by real responses (vendor note 3).
    Unconfirmed attributes are not guessed (AGENTS.md 9).
    """

    name: str
    road_address: str | None = None
    lotno_address: str | None = None
    facility_type: str | None = None
    aircon_count: int | None = None
    capacity: int | None = None
    night_open: bool | None = None  # nght_opn_yn
    holiday_open: bool | None = None  # hldy_opn_yn
    manager_name: str | None = None
    manager_tel: str | None = None
    lat: float | None = None
    lon: float | None = None
    distance_km: float | None = None
    data_base_date: str | None = None  # data_crtr_ymd, 예 "20261001"


class ForecastHour(BaseModel):
    """기상청 초단기예보의 한 시각 (D-032). 확인되지 않은 값은 None이다(0으로 채우지 않는다)."""

    valid_at: UtcDatetime  # 예측 시각 (fcstDate + fcstTime)
    temp_c: float | None = None  # T1H
    humidity_pct: float | None = None  # REH
    pty: float | None = None  # PTY 강수형태 코드 (0 = 없음)
    wind_ms: float | None = None  # WSD


class ForecastResult(BaseModel):
    """앞으로 6시간 이내의 예보 (D-032). 관측이 아니라 예보다.

    AGENTS.md 4의 항목을 예보에 맞춰 싣는다: source, issued_at(관측의 observed_at 에 해당하는
    발표 시각), fetched_at, quality, mode. 값과 단위는 시각별 필드(℃, %, 코드, m/s)다.
    실패·빈 응답이면 hours 가 비고 quality 는 missing 이다. 지어낸 값으로 채우지 않는다.
    """

    hours: list[ForecastHour] = Field(default_factory=list)  # 시각 순
    source: str  # "kma.getUltraSrtFcst" | "demo"
    issued_at: UtcDatetime | None  # 발표 시각 (baseDate + baseTime)
    fetched_at: UtcDatetime
    quality: Quality  # valid | stale | missing
    mode: Mode
    grid: GridRef | None = None
    base_time_kst: str | None = None
    error: ProviderError | None = None
    cache_hit: bool = False

    @classmethod
    def missing(
        cls, source: str, mode: Mode, fetched_at: datetime, **extra: object
    ) -> "ForecastResult":
        return cls(
            source=source,
            issued_at=None,
            fetched_at=fetched_at,
            quality=Quality.MISSING,
            mode=mode,
            **extra,
        )


class EnvironmentSnapshot(BaseModel):
    """What the rule engine sees. Persisted to environment_snapshots before evaluation."""

    id: str | None = None  # assigned when persisted
    mode: Mode
    dong_code: str | None
    created_at: UtcDatetime
    values: dict[EnvKey, EnvValue] = Field(default_factory=dict)
    grid: GridRef | None = None
    station: StationRef | None = None
    errors: list[ProviderError] = Field(default_factory=list)
    data_status: DataStatus
    # D-032 계약 확장: 초단기예보. 4단계 판단에는 쓰지 않는다(생활 카드·안내용).
    # 예보가 없거나 실패해도 data_status 는 바뀌지 않는다.
    forecast: ForecastResult | None = None


class IndoorReading(BaseModel):
    """Effective indoor input passed to the rule engine."""

    observation_id: str | None
    temperature_c: float
    source: str  # "manual"(온습도계) | "display"(룸콘·에어컨 표시, D-036) | "demo"
    observed_at: UtcDatetime
    entered_at: UtcDatetime
    mode: Mode
    # D-029 계약 확장: 실내 상대습도(%). 온습도계가 있는 가구만 입력한다.
    # 모르면 None이고, 추정해서 채우지 않는다 (AGENTS.md 3).
    humidity_pct: float | None = None
    # D-036: 끈적함 체감 ("dry" | "ok" | "sticky"). 습도를 대신하지 않는다(판단에 쓰지 않는다).
    stickiness: str | None = None
