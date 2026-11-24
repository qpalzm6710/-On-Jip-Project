"""우리 집 창 일조: 맑은 날 내 창에 해가 드는 시간 (DECISIONS D-038, 수원 장안구 시범).

태양 위치는 NOAA 천문 공식으로 계산하고, 주변 건물 그림자는 경기기후플랫폼 건물 레이어의
도형과 높이로 계산한다. 구름·나무·발코니·간판은 모른다. 실내를 추정하지 않는다.

원칙:
  - 기준값은 `config/sunlight_v1.yaml` 에만 둔다.
  - 높이가 0으로 기록된 건물(장안구 약 30%)은 높이를 모르는 것으로 본다. 층수가 있으면
    '층수 × 층 높이'로 추정하고, 그 추정이 판단을 가른 시간은 '추정'으로 표시한다.
    층수도 없으면 그 건물이 해를 가리는지 판단하지 않고 '판단 보류' 시간으로 따로 센다
    (모르는 것을 '해가 든다'로 치지 않는다, AGENTS.md 3).
  - 위치는 건물을 찾는 데만 쓰고 저장하지 않는다. 저장하는 것은 건물 ID 뿐이다.
"""

import gzip
import json
import math
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, ConfigDict, Field

from app.domain.enums import Mode

KST = ZoneInfo("Asia/Seoul")
# 지구 반지름 기반 경위도 → 미터 환산 (시범 범위 수 km 안에서는 평면 근사로 충분하다)
_M_PER_DEG_LAT = 110_540.0
_M_PER_DEG_LON_EQ = 111_320.0
_GRID_DEG = 0.003  # 건물 검색용 격자 크기(약 300m). 판단 기준값이 아니라 색인 크기다.


class ReferenceDay(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=1)
    label: str = Field(min_length=1)
    month_day: str = Field(pattern=r"^\d{2}-\d{2}$")


class SunlightConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    sunlight_version: str = Field(min_length=1)
    enabled_modes: list[Mode]
    floor_height_m: float = Field(gt=0, le=10)
    # D-049: 높이 기록이 없는 건물의 높이 = 층수 × floor_height_m + estimate_base_m
    estimate_base_m: float = Field(default=0.0, ge=0, le=10)
    window_center_m: float = Field(ge=0, le=5)
    semi_basement_window_m: float = Field(ge=0, le=3)
    window_offset_m: float = Field(ge=0, le=5)
    search_radius_m: float = Field(gt=0, le=1000)
    step_min: int = Field(gt=0, le=60)
    facade_half_angle_deg: float = Field(gt=0, le=90)
    min_sun_altitude_deg: float = Field(ge=0, lt=30)
    # D-047: 8방위 입력을 건물 외곽선의 실제 벽 방향으로 고친다.
    wall_min_length_m: float = Field(gt=0, le=20)
    wall_match_max_deg: float = Field(gt=0, le=90)
    reference_days: list[ReferenceDay] = Field(min_length=1)


def load_sunlight_config(path: Path) -> SunlightConfig:
    return SunlightConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


# ── 태양 위치 ──────────────────────────────────────────────────────────────────


def sun_position(at: datetime, lat: float, lon: float) -> tuple[float, float]:
    """(고도°, 방위각°) — 방위각은 북쪽 0°, 동쪽 90°. NOAA Solar Calculator 식."""
    at = at.astimezone(ZoneInfo("UTC"))
    jd = at.timestamp() / 86400.0 + 2440587.5
    jc = (jd - 2451545.0) / 36525.0
    mean_long = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360
    mean_anom = 357.52911 + jc * (35999.05029 - 0.0001537 * jc)
    ecc = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc)
    m = math.radians(mean_anom)
    center = (
        math.sin(m) * (1.914602 - jc * (0.004817 + 0.000014 * jc))
        + math.sin(2 * m) * (0.019993 - 0.000101 * jc)
        + math.sin(3 * m) * 0.000289
    )
    omega = math.radians(125.04 - 1934.136 * jc)
    app_long = math.radians(mean_long + center - 0.00569 - 0.00478 * math.sin(omega))
    mean_obliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60
    obliq = math.radians(mean_obliq + 0.00256 * math.cos(omega))
    decl = math.asin(math.sin(obliq) * math.sin(app_long))
    y = math.tan(obliq / 2) ** 2
    l0 = math.radians(mean_long)
    eq_time = 4 * math.degrees(
        y * math.sin(2 * l0)
        - 2 * ecc * math.sin(m)
        + 4 * ecc * y * math.sin(m) * math.cos(2 * l0)
        - 0.5 * y * y * math.sin(4 * l0)
        - 1.25 * ecc * ecc * math.sin(2 * m)
    )
    minutes = at.hour * 60 + at.minute + at.second / 60
    solar_time = (minutes + eq_time + 4 * lon) % 1440
    hour_angle = math.radians(solar_time / 4 + 180 if solar_time < 0 else solar_time / 4 - 180)
    phi = math.radians(lat)
    cos_zen = math.sin(phi) * math.sin(decl) + math.cos(phi) * math.cos(decl) * math.cos(hour_angle)
    zen = math.acos(max(-1.0, min(1.0, cos_zen)))
    altitude = 90 - math.degrees(zen)
    denom = math.cos(phi) * math.sin(zen)
    if abs(denom) < 1e-9:
        azimuth = 180.0
    else:
        cos_az = (math.sin(phi) * math.cos(zen) - math.sin(decl)) / denom
        a = math.degrees(math.acos(max(-1.0, min(1.0, cos_az))))
        azimuth = (a + 180) % 360 if hour_angle > 0 else (540 - a) % 360
    return altitude + refraction_deg(altitude), azimuth


def refraction_deg(altitude: float) -> float:
    """D-049: 대기 굴절 보정(°). NOAA Solar Calculator 식. 해가 낮을수록 실제보다 높게 보인다."""
    if altitude > 85:
        return 0.0
    t = math.tan(math.radians(altitude))
    if altitude > 5:
        arcsec = 58.1 / t - 0.07 / t**3 + 0.000086 / t**5
    elif altitude > -0.575:
        e = altitude
        arcsec = 1735 + e * (-518.2 + e * (103.4 + e * (-12.79 + e * 0.711)))
    else:
        arcsec = -20.772 / t
    return arcsec / 3600


# ── 건물 자료 ──────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class Building:
    id: str
    dong: str | None
    height_m: float | None  # 기록된 높이. 0은 이미 None으로 바뀌어 있다.
    floors: int | None
    approval_year: int | None
    name: str | None
    ring: tuple[tuple[float, float], ...]  # (경도, 위도)

    @property
    def centroid(self) -> tuple[float, float]:
        xs = [p[0] for p in self.ring]
        ys = [p[1] for p in self.ring]
        return sum(xs) / len(xs), sum(ys) / len(ys)


class BuildingIndex:
    def __init__(self, buildings: list[Building], meta: dict):
        self.meta = meta
        self._by_id = {b.id: b for b in buildings}
        self._grid: dict[tuple[int, int], list[Building]] = {}
        for b in buildings:
            xs = [p[0] for p in b.ring]
            ys = [p[1] for p in b.ring]
            for gx in range(_cell(min(xs)), _cell(max(xs)) + 1):
                for gy in range(_cell(min(ys)), _cell(max(ys)) + 1):
                    self._grid.setdefault((gx, gy), []).append(b)

    def __len__(self) -> int:
        return len(self._by_id)

    def get(self, building_id: str) -> Building | None:
        return self._by_id.get(building_id)

    def near(self, lon: float, lat: float, radius_m: float) -> list[Building]:
        reach = math.ceil(radius_m / _M_PER_DEG_LAT / _GRID_DEG)
        cx, cy = _cell(lon), _cell(lat)
        seen: dict[str, Building] = {}
        for gx in range(cx - reach, cx + reach + 1):
            for gy in range(cy - reach, cy + reach + 1):
                for b in self._grid.get((gx, gy), ()):
                    seen[b.id] = b
        return list(seen.values())

    def dongs(self) -> list[str]:
        """건물 자료가 있는 동 이름(가나다순)."""
        return sorted({b.dong for b in self._by_id.values() if b.dong})

    def search(self, dong: str, query: str, limit: int) -> list[Building]:
        """D-060: 위치 없이 찾기. 그 동에서 이름에 검색어가 들어간 건물(이름순)."""
        needle = query.strip().casefold().replace(" ", "")
        if not needle:
            return []
        found = [
            b
            for b in self._by_id.values()
            if b.dong == dong and b.name and needle in b.name.casefold().replace(" ", "")
        ]
        found.sort(key=lambda b: (b.name, b.id))
        return found[:limit]

    def candidates(self, lon: float, lat: float, radius_m: float, limit: int) -> list[Building]:
        """이 점을 품은 건물을 먼저, 그다음 가까운 순으로 돌려준다 (가입 때 고르게 한다)."""
        frame = LocalFrame(lon, lat)
        scored = []
        for b in self.near(lon, lat, radius_m):
            ring = [frame.xy(p) for p in b.ring]
            if _inside((0.0, 0.0), ring):
                scored.append((0.0, b))
                continue
            d = _distance_to_ring((0.0, 0.0), ring)
            if d <= radius_m:
                scored.append((d, b))
        scored.sort(key=lambda s: (s[0], s[1].id))
        return [b for _, b in scored[:limit]]


def _cell(deg: float) -> int:
    return math.floor(deg / _GRID_DEG)


@lru_cache(maxsize=2)
def load_building_index(path: Path) -> BuildingIndex:
    payload = json.loads(gzip.decompress(path.read_bytes()).decode("utf-8"))
    columns = payload["columns"]
    if columns != ["id", "dong", "height_m", "floors", "approval_year", "name", "ring"]:
        raise ValueError("unexpected building file columns")
    buildings = [
        Building(
            id=row[0],
            dong=row[1],
            height_m=row[2],
            floors=row[3],
            approval_year=row[4],
            name=row[5],
            ring=tuple((p[0], p[1]) for p in row[6]),
        )
        for row in payload["buildings"]
    ]
    meta = {k: v for k, v in payload.items() if k not in ("columns", "buildings")}
    return BuildingIndex(buildings, meta)


# ── 평면 기하 ──────────────────────────────────────────────────────────────────


class LocalFrame:
    """기준점 둘레 수백 m 를 평면(동쪽 x, 북쪽 y, 미터)으로 본다."""

    def __init__(self, lon0: float, lat0: float):
        self.lon0, self.lat0 = lon0, lat0
        self.kx = _M_PER_DEG_LON_EQ * math.cos(math.radians(lat0))

    def xy(self, p: tuple[float, float]) -> tuple[float, float]:
        return (p[0] - self.lon0) * self.kx, (p[1] - self.lat0) * _M_PER_DEG_LAT


def _edges(ring):
    return zip(ring, ring[1:] + ring[:1], strict=True)


def _inside(pt, ring) -> bool:
    x, y = pt
    hit = False
    for (x0, y0), (x1, y1) in _edges(ring):
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
            hit = not hit
    return hit


def _distance_to_ring(pt, ring) -> float:
    px, py = pt
    best = math.inf
    for (x0, y0), (x1, y1) in _edges(ring):
        dx, dy = x1 - x0, y1 - y0
        seg = dx * dx + dy * dy
        u = 0.0 if seg == 0 else max(0.0, min(1.0, ((px - x0) * dx + (py - y0) * dy) / seg))
        best = min(best, math.hypot(px - (x0 + u * dx), py - (y0 + u * dy)))
    return best


def _ray_hits(origin, direction, ring) -> list[float]:
    """반직선 origin + t·direction 이 고리의 변과 만나는 t(>0) 목록."""
    ox, oy = origin
    dx, dy = direction
    hits = []
    for (x0, y0), (x1, y1) in _edges(ring):
        ex, ey = x1 - x0, y1 - y0
        denom = dx * ey - dy * ex
        if abs(denom) < 1e-12:
            continue
        t = ((x0 - ox) * ey - (y0 - oy) * ex) / denom
        u = ((x0 - ox) * dy - (y0 - oy) * dx) / denom
        if t > 1e-6 and 0.0 <= u <= 1.0:
            hits.append(t)
    return hits


def _direction(azimuth_deg: float) -> tuple[float, float]:
    a = math.radians(azimuth_deg)
    return math.sin(a), math.cos(a)


def _angle_gap(a: float, b: float) -> float:
    return abs((a - b + 180) % 360 - 180)


# ── 계산 ───────────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class SunInterval:
    start: datetime  # 한국 시간
    end: datetime


@dataclass(frozen=True)
class DaySunlight:
    key: str
    label: str
    day: date
    facing_min: int  # 건물이 하나도 없다면 창 앞에 해가 있는 시간(분)
    sunny_min: int  # 주변 건물을 넣고도 해가 드는 시간(분)
    uncertain_min: int  # 높이를 모르는 건물 때문에 판단하지 못한 시간(분)
    estimated: bool  # 층수로 추정한 높이가 판단을 가른 시간이 있는가
    intervals: tuple[SunInterval, ...]
    azimuth_deg: float = 0.0  # 계산에 쓴 창 방향(D-047: 실제 벽 방향으로 고친 값)
    wall_matched: bool = False  # 건물 외곽선에서 입력 방향에 맞는 벽을 찾았는가


@dataclass(frozen=True)
class WindowSpec:
    building: Building
    floor: int  # 1 이상은 지상 층, 0은 반지하
    azimuth_deg: float  # 창이 향한 방향(북 0°, 동 90°)


def window_height_m(cfg: SunlightConfig, floor: int) -> float:
    if floor <= 0:
        return cfg.semi_basement_window_m
    return (floor - 1) * cfg.floor_height_m + cfg.window_center_m


def _height(b: Building, cfg: SunlightConfig) -> tuple[float | None, bool]:
    """(높이 m, 추정인가). 높이도 층수도 없으면 (None, False)."""
    if b.height_m is not None:
        return b.height_m, False
    if b.floors:
        return b.floors * cfg.floor_height_m + cfg.estimate_base_m, True
    return None, False


def _signed_area(ring) -> float:
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in _edges(ring)) / 2


def wall_for_facing(ring, facing_deg: float, cfg: SunlightConfig):
    """D-047: 바깥 방향이 facing_deg 에 가장 가까운 벽을 찾는다.

    평면 좌표(m)의 외곽선 ring 에서, 길이가 cfg.wall_min_length_m 이상인 벽 가운데 바깥 법선 방향이
    입력 방향과 가장 가까운 벽(같으면 긴 벽)을 고른다. 그 차이가 cfg.wall_match_max_deg 를 넘으면
    입력과 건물 모양이 맞지 않는 것으로 보고 None 을 돌려준다.
    반환: (벽 가운데 x, y, 벽의 실제 바깥 방향°) 또는 None.
    """
    ccw = _signed_area(ring) > 0
    best = None
    for (x0, y0), (x1, y1) in _edges(ring):
        dx, dy = x1 - x0, y1 - y0
        length = math.hypot(dx, dy)
        if length < cfg.wall_min_length_m:
            continue
        nx, ny = (dy, -dx) if ccw else (-dy, dx)  # 바깥쪽 법선
        normal = math.degrees(math.atan2(nx, ny)) % 360
        gap = _angle_gap(normal, facing_deg)
        key = (gap, -length)
        if best is None or key < best[0]:
            best = (key, (x0 + x1) / 2, (y0 + y1) / 2, normal)
    if best is None or best[0][0] > cfg.wall_match_max_deg:
        return None
    return best[1], best[2], best[3]


def window_origin(frame: LocalFrame, spec: WindowSpec, cfg: SunlightConfig):
    """창 위치(평면 좌표)와 계산에 쓸 창 방향, 실제 벽을 찾았는지."""
    ring = [frame.xy(p) for p in spec.building.ring]
    wall = wall_for_facing(ring, spec.azimuth_deg, cfg)
    if wall is None:
        return _window_point(frame, spec, cfg), spec.azimuth_deg, False
    mx, my, normal = wall
    d = _direction(normal)
    return (mx + cfg.window_offset_m * d[0], my + cfg.window_offset_m * d[1]), normal, True


def _window_point(frame: LocalFrame, spec: WindowSpec, cfg: SunlightConfig):
    ring = [frame.xy(p) for p in spec.building.ring]
    cx = sum(p[0] for p in ring) / len(ring)
    cy = sum(p[1] for p in ring) / len(ring)
    d = _direction(spec.azimuth_deg)
    hits = _ray_hits((cx, cy), d, ring)
    reach = max(hits) if hits else 0.0  # 그 방향으로 가장 바깥 벽
    t = reach + cfg.window_offset_m
    return cx + t * d[0], cy + t * d[1]


def compute_day(
    index: BuildingIndex,
    spec: WindowSpec,
    cfg: SunlightConfig,
    day: date,
    key: str,
    label: str,
) -> DaySunlight:
    lon0, lat0 = spec.building.centroid
    frame = LocalFrame(lon0, lat0)
    origin, azimuth, wall_matched = window_origin(frame, spec, cfg)
    wh = window_height_m(cfg, spec.floor)
    blockers = []
    for b in index.near(lon0, lat0, cfg.search_radius_m):
        ring = [frame.xy(p) for p in b.ring]
        if b.id == spec.building.id and _inside(origin, ring):
            continue  # 창이 자기 벽 안쪽으로 잡힌 이상한 도형이면 자기 건물은 뺀다
        height, estimated = _height(b, cfg)
        if height is not None and height <= wh:
            continue  # 창보다 낮은 건물은 어떤 고도에서도 가리지 않는다
        blockers.append((ring, height, estimated))

    step = timedelta(minutes=cfg.step_min)
    start = datetime(day.year, day.month, day.day, tzinfo=KST)
    sunny_steps: list[datetime] = []
    facing = uncertain = 0
    used_estimate = False
    t = start
    while t < start + timedelta(days=1):
        alt, az = sun_position(t + step / 2, lat0, lon0)
        if alt >= cfg.min_sun_altitude_deg and (
            _angle_gap(az, azimuth) <= cfg.facade_half_angle_deg
        ):
            facing += 1
            d = _direction(az)
            rise = math.tan(math.radians(alt))
            blocked_exact = blocked_estimate = unknown = False
            for ring, height, estimated in blockers:
                hits = _ray_hits(origin, d, ring)
                if _inside(origin, ring):
                    hits.append(0.0)
                hits = [h for h in hits if h <= cfg.search_radius_m]
                if not hits:
                    continue
                ray_h = wh + min(hits) * rise
                if height is None:
                    unknown = True
                elif ray_h < height:
                    if estimated:
                        blocked_estimate = True
                    else:
                        blocked_exact = True
                        break
            if blocked_exact:
                pass
            elif blocked_estimate:
                used_estimate = True
            elif unknown:
                uncertain += 1
            else:
                sunny_steps.append(t)
        t += step

    intervals: list[SunInterval] = []
    for s in sunny_steps:
        if intervals and intervals[-1].end == s:
            intervals[-1] = SunInterval(intervals[-1].start, s + step)
        else:
            intervals.append(SunInterval(s, s + step))
    if sunny_steps and any(
        _estimated_decides(blockers, origin, wh, s + step / 2, lat0, lon0, cfg) for s in sunny_steps
    ):
        used_estimate = True
    return DaySunlight(
        key=key,
        label=label,
        day=day,
        facing_min=facing * cfg.step_min,
        sunny_min=len(sunny_steps) * cfg.step_min,
        uncertain_min=uncertain * cfg.step_min,
        estimated=used_estimate,
        intervals=tuple(intervals),
        azimuth_deg=round(azimuth, 1),
        wall_matched=wall_matched,
    )


def _estimated_decides(blockers, origin, wh, at, lat0, lon0, cfg) -> bool:
    """해가 든다고 본 시각에, 추정 높이 건물이 한 층만 더 높았어도 가렸을까."""
    alt, az = sun_position(at, lat0, lon0)
    d = _direction(az)
    rise = math.tan(math.radians(alt))
    for ring, height, estimated in blockers:
        if not estimated:
            continue
        hits = [h for h in _ray_hits(origin, d, ring) if h <= cfg.search_radius_m]
        if hits and wh + min(hits) * rise < height + cfg.floor_height_m:
            return True
    return False


def reference_dates(cfg: SunlightConfig, today: date) -> list[tuple[str, str, date]]:
    """설정의 기준일을 '오늘 이후 가장 가까운 그날'로 바꾼다."""
    out = []
    for ref in cfg.reference_days:
        month, day = (int(x) for x in ref.month_day.split("-"))
        candidate = date(today.year, month, day)
        if candidate < today:
            candidate = date(today.year + 1, month, day)
        out.append((ref.key, ref.label, candidate))
    return out
