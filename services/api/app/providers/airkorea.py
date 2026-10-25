"""AirKorea 측정소정보 + 대기오염정보 adapter. WP3 implements."""

from collections.abc import Callable
from datetime import datetime

from pydantic import SecretStr
from sqlalchemy.orm import Session

from app.domain.enums import Mode
from app.domain.env import AirResult
from app.domain.regions import Region

from .base import CallRecorder, null_recorder


class AirKoreaProvider:
    def __init__(
        self,
        service_key: SecretStr | None,
        *,
        session_factory: Callable[[], Session],  # for dong_station_mappings persistence
        mode: Mode = Mode.LIVE,
        timeout_s: float = 10.0,
        recorder: CallRecorder = null_recorder,
        base_url: str | None = None,
    ) -> None:
        raise NotImplementedError

    async def get_current(self, region: Region, now: datetime) -> AirResult:
        raise NotImplementedError

    async def aclose(self) -> None:
        raise NotImplementedError
