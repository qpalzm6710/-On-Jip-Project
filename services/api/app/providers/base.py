"""Provider (adapter) interfaces. Master-owned contract.

Live and demo/fixture implementations follow the same interface. Implementations must:
- never put service keys in logs, exceptions, EnvValue.note, ProviderError or call records;
- return missing EnvValues (not fake values) on failure and attach a classified ProviderError;
- keep the original observed_at/fetched_at when serving from cache.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from app.domain.enums import Mode, ProviderErrorType
from app.domain.env import AirResult, RegionContext, WeatherResult
from app.domain.regions import Region


@dataclass(frozen=True)
class ProviderCallRecord:
    provider: str  # "kma" | "airkorea" | "ggclimate"
    operation: str  # e.g. "getUltraSrtNcst"
    cache_key: str | None  # e.g. "60,127,20261026 0900" or station name; no secrets
    mode: Mode
    called_at: datetime
    success: bool
    http_status: int | None = None
    error_type: ProviderErrorType | None = None
    result_code: str | None = None
    duration_ms: int | None = None


class CallRecorder(Protocol):
    """Persists ProviderCallRecord rows (provider_call_log). Called once per real HTTP call,
    never on cache hits."""

    def __call__(self, record: ProviderCallRecord) -> None: ...


class WeatherProvider(Protocol):
    async def get_current(self, region: Region, now: datetime) -> WeatherResult: ...


class AirProvider(Protocol):
    async def get_current(self, region: Region, now: datetime) -> AirResult: ...


class RegionProvider(Protocol):
    async def get_context(self, dong_code: str) -> RegionContext | None: ...

    def status(self) -> str:
        """One of: "완료", "다운로드 파일로 대체", "외부 승인 대기", "자료 미확보"."""
        ...


def null_recorder(record: ProviderCallRecord) -> None:
    return None
