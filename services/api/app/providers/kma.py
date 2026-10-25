"""KMA 단기예보 조회서비스 getUltraSrtNcst adapter. WP2 implements."""

from datetime import datetime

from pydantic import SecretStr

from app.domain.enums import Mode
from app.domain.env import WeatherResult
from app.domain.regions import Region

from .base import CallRecorder, null_recorder


class KmaWeatherProvider:
    def __init__(
        self,
        service_key: SecretStr | None,
        *,
        mode: Mode = Mode.LIVE,
        available_after_min: int = 10,
        timeout_s: float = 10.0,
        recorder: CallRecorder = null_recorder,
        base_url: str | None = None,
    ) -> None:
        raise NotImplementedError

    async def get_current(self, region: Region, now: datetime) -> WeatherResult:
        raise NotImplementedError

    async def aclose(self) -> None:
        raise NotImplementedError
