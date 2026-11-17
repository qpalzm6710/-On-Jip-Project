"""기상청 API허브 종관기상관측(ASOS) 일자료 — 최근 며칠의 일평균기온 (DECISIONS D-048).

확인 근거: docs/vendor/기상청_API허브_확인내용.md 5절 (팀원 실제 호출, 2026-11-17).
  - 요청: https://apihub.kma.go.kr/api/typ01/url/kma_sfcdd3.php
    ?tm1=YYYYMMDD&tm2=YYYYMMDD&stn=…&help=0&authKey=…
  - 응답: 텍스트 표(공백 구분). '#'으로 시작하는 줄은 설명.
    첫 두 열은 TM(관측일 YYYYMMDD)·STN(지점번호),
    일평균기온 TA_AVG(℃)는 11번째 열.
  - -9 / -9.0 / -9.00 은 결측 표시로 보인다(미확인). 지어내지 않고 결측으로 센다.

인증키(authKey)는 서버 환경변수 KMA_APIHUB_KEY 로만 읽는다.
요청 주소에 키가 들어가므로 주소를 로그·오류에 남기지 않는다.
실패는 빈 목록이다(값을 지어내지 않는다, AGENTS.md 3).
"""

import asyncio
import math
from datetime import UTC, date, datetime, timedelta

import httpx
from pydantic import SecretStr

URL = "https://apihub.kma.go.kr/api/typ01/url/kma_sfcdd3.php"
SOURCE = "kma.asos.kma_sfcdd3"
TA_AVG_COLUMN = 10  # 0부터 센다. 11번째 열
MISSING_AT_OR_BELOW = -9.0  # [미확인] 결측 표시값


def parse_daily_means(text: str, station: int) -> dict[date, float | None]:
    """응답 본문 → {관측일: 일평균기온 또는 None(결측)}. 다른 지점·읽을 수 없는 줄은 버린다."""
    out: dict[date, float | None] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        cols = line.replace(",", " ").split()
        if len(cols) <= TA_AVG_COLUMN:
            continue
        try:
            day = datetime.strptime(cols[0], "%Y%m%d").date()
            stn = int(cols[1])
            value = float(cols[TA_AVG_COLUMN])
        except ValueError:
            continue
        if stn != station:
            continue
        out[day] = None if (not math.isfinite(value) or value <= MISSING_AT_OR_BELOW) else value
    return out


class KmaAsosProvider:
    """지점·기간별 일평균기온. 같은 (지점, 마지막 날) 요청은 프로세스 안에서 한 번만 부른다."""

    def __init__(self, api_key: SecretStr | None, *, timeout_s: float = 5.0) -> None:
        self._key = api_key
        self._client = httpx.AsyncClient(timeout=timeout_s, follow_redirects=False)
        self._cache: dict[tuple[int, date, int], tuple[dict[date, float | None], datetime]] = {}
        self._lock = asyncio.Lock()

    @property
    def configured(self) -> bool:
        return self._key is not None and bool(self._key.get_secret_value())

    async def daily_means(
        self, station: int, last_day: date, days: int
    ) -> tuple[dict[date, float | None], datetime] | None:
        """(일평균기온, 받은 시각). 키가 없거나 실패하면 None."""
        if not self.configured:
            return None
        key = (station, last_day, days)
        async with self._lock:
            if key in self._cache:
                return self._cache[key]
            first = last_day - timedelta(days=days - 1)
            params = {
                "tm1": first.strftime("%Y%m%d"),
                "tm2": last_day.strftime("%Y%m%d"),
                "stn": str(station),
                "help": "0",
                "authKey": self._key.get_secret_value(),
            }
            try:
                response = await self._client.get(URL, params=params)
            except (httpx.RequestError, TimeoutError):
                return None  # 예외 문구에는 요청 주소(키 포함)가 섞일 수 있어 남기지 않는다
            if response.status_code != 200:
                return None
            means = parse_daily_means(response.text, station)
            if not means:
                return None
            result = (means, datetime.now(UTC))
            self._cache = {k: v for k, v in self._cache.items() if k[1] >= last_day}
            self._cache[key] = result
            return result

    async def aclose(self) -> None:
        await self._client.aclose()
