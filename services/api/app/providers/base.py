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
from app.domain.env import AirResult, ForecastResult, RegionContext, Shelter, WeatherResult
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


class ForecastProvider(Protocol):
    """앞으로 6시간 이내 예보 (D-032, 계약 추가 2026-11-10).

    WeatherProvider 와 따로 둔다: 실황은 4단계 판단의 필수 입력이고 예보는 선택 입력이라,
    예보의 실패가 실황 결과에 섞이지 않게 한다.
    """

    async def get_forecast(self, region: Region, now: datetime) -> ForecastResult: ...


class AirProvider(Protocol):
    async def get_current(self, region: Region, now: datetime) -> AirResult: ...


class RegionProvider(Protocol):
    """경기기후플랫폼 지역 열환경 컨텍스트 (D-025).

    계약 변경(2026-11-02): `get_context`가 dong_code 대신 Region을 받는다. 더위 강도 등급 래스터는
    건물 단위 해상도라 한 점이 행정동을 대표하지 못해(vendor note 4) 좌표 기반 다중 지점 샘플링이
    필요하기 때문이다. `get_shelters`는 신설이다.
    """

    async def get_context(self, region: Region) -> RegionContext | None: ...

    async def get_home_context(
        self, region: Region, lon: float, lat: float
    ) -> RegionContext | None:
        """가구 위치 주변의 더위 강도 등급 요약 (D-035, 계약 추가 2026-11-10).

        lon/lat 은 이미 뭉갠 좌표다. 구현은 이 좌표를 호출 기록·로그에 남기지 않는다.
        """
        ...

    async def get_shelters(self, region: Region, limit: int = 3) -> list[Shelter]:
        """[4단계] 냉방 가동이 어려운 가구에 안내할 인근 무더위쉼터. 실패하면 빈 목록."""
        ...

    def status(self) -> str:
        """One of: "완료", "다운로드 파일로 대체", "외부 승인 대기", "자료 미확보"."""
        ...


def null_recorder(record: ProviderCallRecord) -> None:
    return None
