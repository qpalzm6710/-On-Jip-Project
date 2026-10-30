"""Gyeonggi dong registry loaded from data/reference/gyeonggi_dong_grid.csv.

CSV header (produced by WP2 script, UTF-8):
    dong_code,sido,sigungu,eupmyeondong,nx,ny,lon,lat
Only 읍면동-level rows (eupmyeondong non-empty) of 경기도 are included.
"""

import csv
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, field_validator

CSV_COLUMNS = ["dong_code", "sido", "sigungu", "eupmyeondong", "nx", "ny", "lon", "lat"]


class Region(BaseModel):
    dong_code: str
    sido: str
    sigungu: str
    eupmyeondong: str
    nx: int
    ny: int
    lon: float | None = None  # WGS84; None -> AirKorea name search fallback (QA E2)
    lat: float | None = None

    @field_validator("lon", "lat", mode="before")
    @classmethod
    def _blank_is_none(cls, value):
        return None if value in ("", None) else value

    @property
    def label(self) -> str:
        return f"{self.sido} {self.sigungu} {self.eupmyeondong}"


class RegionRegistry:
    def __init__(self, regions: list[Region]):
        self._by_code = {r.dong_code: r for r in regions}

    @classmethod
    def from_csv(cls, path: Path) -> "RegionRegistry":
        with path.open(encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
        return cls([Region(**row) for row in rows])

    def get(self, dong_code: str | None) -> Region | None:
        if not dong_code:
            return None
        return self._by_code.get(dong_code)

    def search(self, q: str, limit: int = 20) -> list[Region]:
        q = q.strip()
        if not q:
            return []
        terms = q.split()
        hits = [r for r in self._by_code.values() if all(t in r.label for t in terms)]
        return hits[:limit]

    def __len__(self) -> int:
        return len(self._by_code)


@lru_cache(maxsize=4)
def load_registry(path: str) -> RegionRegistry:
    return RegionRegistry.from_csv(Path(path))
