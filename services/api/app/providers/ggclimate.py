"""Gyeonggi climate platform region context. WP6 (conditional) — not started in P0 (no key/file).

NullRegionProvider reports the reason so the UI shows '지역 열환경 자료 준비 중'.
"""

from app.domain.env import RegionContext


class NullRegionProvider:
    def __init__(self, status: str = "자료 미확보") -> None:
        self._status = status

    async def get_context(self, dong_code: str) -> RegionContext | None:
        return None

    def status(self) -> str:
        return self._status
