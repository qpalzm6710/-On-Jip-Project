"""Build snapshots without synthetic fallback values."""

import asyncio
from datetime import datetime, timedelta

from app.domain.enums import (
    AIR_KEYS,
    WEATHER_KEYS,
    DataStatus,
    EnvKey,
    Mode,
    ProviderErrorType,
    Quality,
)
from app.domain.env import EnvironmentSnapshot, EnvValue, IndoorReading, ProviderError
from app.domain.regions import Region
from app.providers.base import AirProvider, WeatherProvider
from app.rules.config import RulesConfig

UNITS = {
    EnvKey.TEMP_C: "°C",
    EnvKey.HUMIDITY_PCT: "%",
    EnvKey.PTY: "code",
    EnvKey.WIND_MS: "m/s",
    EnvKey.PM10: "µg/m³",
    EnvKey.PM25: "µg/m³",
    EnvKey.PM10_GRADE: "grade",
    EnvKey.PM25_GRADE: "grade",
}


def apply_staleness(value: EnvValue, now: datetime, max_age_min: int) -> EnvValue:
    """Preserve timestamps and invalid quality; only age valid observations."""
    if (
        value.quality == Quality.VALID
        and value.observed_at is not None
        and now - value.observed_at > timedelta(minutes=max_age_min)
    ):
        return value.model_copy(update={"quality": Quality.STALE})
    return value.model_copy()


async def build_snapshot(
    region: Region | None,
    mode: Mode,
    weather: WeatherProvider,
    air: AirProvider,
    rules: RulesConfig,
    now: datetime,
) -> EnvironmentSnapshot:
    values = {key: EnvValue.missing(key, UNITS[key], "unavailable", mode, now) for key in EnvKey}
    errors = []
    grid = station = None
    if region is not None:
        results = await asyncio.gather(
            weather.get_current(region, now), air.get_current(region, now), return_exceptions=True
        )
        for result, provider, keys in zip(
            results, ("kma", "airkorea"), (WEATHER_KEYS, AIR_KEYS), strict=True
        ):
            if isinstance(result, Exception):
                # Never expose exception text, which could contain credentials.
                errors.append(
                    ProviderError(
                        provider=provider,
                        error_type=ProviderErrorType.UPSTREAM_UNAVAILABLE,
                        occurred_at=now,
                    )
                )
                for key in keys:
                    values[key] = EnvValue.missing(key, UNITS[key], provider, mode, now)
                continue
            if isinstance(result, BaseException):
                raise result
            if result.error is not None:
                errors.append(result.error)
            if provider == "kma":
                grid = result.grid
            else:
                station = result.station
            for key in keys:
                value = result.values.get(key)
                if (
                    value is None
                    or value.mode != mode
                    or (mode == Mode.LIVE and value.source == "demo")
                ):
                    value = EnvValue.missing(key, UNITS[key], provider, mode, now)
                if value.source.startswith("kma"):
                    value = apply_staleness(value, now, rules.stale_after_min.kma)
                elif value.source.startswith("airkorea"):
                    value = apply_staleness(value, now, rules.stale_after_min.airkorea)
                values[key] = value
    valid_count = sum(value.quality == Quality.VALID for value in values.values())
    status = (
        DataStatus.INSUFFICIENT
        if region is None or not valid_count
        else DataStatus.OK
        if valid_count == len(EnvKey)
        else DataStatus.PARTIAL
    )
    return EnvironmentSnapshot(
        mode=mode,
        dong_code=region.dong_code if region else None,
        created_at=now,
        values=values,
        grid=grid,
        station=station,
        errors=errors,
        data_status=status,
    )


def indoor_quality(indoor: IndoorReading, rules: RulesConfig, now: datetime) -> str:
    return (
        Quality.STALE
        if now - indoor.observed_at > timedelta(minutes=rules.stale_after_min.indoor_manual)
        else Quality.VALID
    )
