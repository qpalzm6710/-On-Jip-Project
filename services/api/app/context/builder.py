"""Environment snapshot builder. WP4 implements. Signatures are a master-owned contract."""

from datetime import datetime

from app.domain.enums import Mode
from app.domain.env import EnvironmentSnapshot, EnvValue, IndoorReading
from app.domain.regions import Region
from app.providers.base import AirProvider, WeatherProvider
from app.rules.config import RulesConfig


def apply_staleness(value: EnvValue, now: datetime, max_age_min: int) -> EnvValue:
    """Return a copy marked stale if observed_at is older than max_age_min. Never touches
    observed_at/fetched_at. missing stays missing."""
    raise NotImplementedError


async def build_snapshot(
    region: Region | None,
    mode: Mode,
    weather: WeatherProvider,
    air: AirProvider,
    rules: RulesConfig,
    now: datetime,
) -> EnvironmentSnapshot:
    """Call providers (concurrently), apply staleness per source, compute data_status.

    region=None (행정동 모름) -> no provider calls, all values missing, data_status=insufficient.
    The returned snapshot has id=None; the caller persists it.
    """
    raise NotImplementedError


def indoor_quality(indoor: IndoorReading, rules: RulesConfig, now: datetime) -> str:
    """Return Quality.VALID or Quality.STALE (rules.stale_after_min.indoor_manual)."""
    raise NotImplementedError
