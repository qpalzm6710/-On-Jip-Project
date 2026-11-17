"""우리 집 창 일조 계산 (D-038). 합성 건물로 그림자 판단을, 실제 자료로 적재를 확인한다."""

from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from app.sunlight import (
    Building,
    BuildingIndex,
    WindowSpec,
    compute_day,
    load_building_index,
    load_sunlight_config,
    reference_dates,
    sun_position,
    window_height_m,
)

ROOT = Path(__file__).resolve().parents[2]
LON0, LAT0 = 127.0, 37.3
M_LAT = 1 / 110_540.0  # 1m 의 위도 차
M_LON = 1 / (111_320.0 * 0.7951)  # 위도 37.3° 에서 1m 의 경도 차 (cos 37.3° ≒ 0.7951)


@pytest.fixture(scope="module")
def cfg():
    return load_sunlight_config(ROOT / "config" / "sunlight_v1.yaml")


def box(bid, x0, y0, x1, y1, height=None, floors=None):
    """기준점에서 동쪽 x, 북쪽 y (m) 사각형 건물."""
    ring = tuple(
        (LON0 + x * M_LON, LAT0 + y * M_LAT) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))
    )
    return Building(bid, "시험동", height, floors, None, None, ring)


HOME = box("home", -5, -5, 5, 5, height=6.0)
WINTER = date(2026, 12, 21)


def run(cfg, *others, floor=1, azimuth=180):
    index = BuildingIndex([HOME, *others], {})
    return compute_day(index, WindowSpec(HOME, floor, azimuth), cfg, WINTER, "w", "동지")


def test_sun_position_matches_solstice_noon():
    noon = datetime(2026, 12, 21, 3, 30, tzinfo=UTC)  # 12:30 KST, 남중 무렵
    altitude, azimuth = sun_position(noon, LAT0, LON0)
    assert altitude == pytest.approx(90 - LAT0 - 23.44, abs=0.5)
    assert azimuth == pytest.approx(180, abs=5)
    summer_alt, _ = sun_position(datetime(2027, 6, 21, 3, 30, tzinfo=UTC), LAT0, LON0)
    assert summer_alt == pytest.approx(90 - LAT0 + 23.44, abs=0.5)


def test_open_field_south_window_gets_all_facing_time(cfg):
    result = run(cfg)
    assert result.facing_min > 0 and result.sunny_min == result.facing_min
    assert result.uncertain_min == 0 and result.estimated is False
    north = run(cfg, azimuth=0)
    assert north.facing_min == 0 and north.sunny_min == 0  # 겨울 북향 창에는 해가 들지 않는다


def test_tall_building_to_the_south_casts_shadow(cfg):
    tower = box("tower", -30, -40, 30, -20, height=45.0)
    assert run(cfg, tower).sunny_min < run(cfg).sunny_min
    # 같은 건물이라도 높은 층 창은 덜 가린다
    assert run(cfg, tower, floor=1).sunny_min <= run(cfg, tower, floor=12).sunny_min


def test_low_building_does_not_block(cfg):
    shed = box("shed", -30, -40, 30, -20, height=1.0)
    assert run(cfg, shed).sunny_min == run(cfg).sunny_min


def test_unknown_height_is_uncertain_not_sunny(cfg):
    mystery = box("mystery", -30, -40, 30, -20)  # 높이도 층수도 없다
    result = run(cfg, mystery)
    assert result.uncertain_min > 0
    assert result.sunny_min + result.uncertain_min <= result.facing_min


def test_floor_estimate_is_flagged(cfg):
    estimated = box("estimated", -30, -40, 30, -20, floors=15)  # 높이 0 기록, 층수만 있다
    assert run(cfg, estimated).estimated is True


def test_window_height_and_semi_basement(cfg):
    assert window_height_m(cfg, 0) == cfg.semi_basement_window_m
    assert window_height_m(cfg, 1) == cfg.window_center_m
    assert window_height_m(cfg, 3) == 2 * cfg.floor_height_m + cfg.window_center_m


def test_reference_dates_roll_to_next_occurrence(cfg):
    days = reference_dates(cfg, date(2026, 12, 22))
    assert [d for _, _, d in days] == [date(2027, 12, 21), date(2027, 6, 21)]


def test_real_building_file_loads_with_unknown_heights_as_none():
    index = load_building_index(ROOT / "data" / "reference" / "suwon_jangan_buildings.json.gz")
    assert len(index) == 18025
    assert index.meta["source"].startswith("경기기후플랫폼")
    heights = [index.get(b).height_m for b in ("TM_BLDG_INFO.1188650", "TM_BLDG_INFO.1169345")]
    assert heights == [14.5, None]  # 기록 0 은 높이로 쓰지 않는다


# ---------- D-047 실제 벽 방향 보정 ----------


def _rect(w, h, rotate_deg=0.0):
    """원점 중심 w×h 사각형(평면 m). 시계 방향으로 rotate_deg 돌린다(북 0°, 동 90° 기준)."""
    import math

    pts = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    a = math.radians(rotate_deg)
    # 방위각이 시계 방향으로 늘도록 평면 좌표를 돌린다.
    return [(x * math.cos(a) + y * math.sin(a), -x * math.sin(a) + y * math.cos(a)) for x, y in pts]


def test_wall_for_facing_picks_the_south_wall(cfg):
    from app.sunlight import wall_for_facing

    x, y, normal = wall_for_facing(_rect(20, 10), 180, cfg)
    assert (round(x, 6), round(y, 6), round(normal)) == (0, -5, 180)
    # 고리 방향(시계·반시계)이 달라도 바깥쪽을 고른다.
    _, _, normal = wall_for_facing(list(reversed(_rect(20, 10))), 180, cfg)
    assert round(normal) == 180


def test_wall_for_facing_uses_the_real_wall_of_a_rotated_building(cfg):
    from app.sunlight import wall_for_facing

    _, _, normal = wall_for_facing(_rect(20, 10, rotate_deg=20), 180, cfg)
    assert abs(normal - 200) < 0.5  # '남'을 골라도 실제 벽은 남남서(200°)


def test_wall_for_facing_gives_up_when_no_wall_matches(cfg):
    from app.sunlight import wall_for_facing

    strict = cfg.model_copy(update={"wall_match_max_deg": 30})
    assert wall_for_facing(_rect(20, 10), 135, strict) is None  # 가장 가까운 벽도 45° 차이
    tiny = cfg.model_copy(update={"wall_min_length_m": 50})
    assert wall_for_facing(_rect(20, 10), 180, tiny) is None  # 창이 될 만한 벽이 없다


def test_open_ratio_leaves_out_unknown_minutes():
    from types import SimpleNamespace

    from app.routers.guide import open_ratio

    assert open_ratio(SimpleNamespace(facing_min=600, sunny_min=300, uncertain_min=0)) == 50
    assert open_ratio(SimpleNamespace(facing_min=600, sunny_min=300, uncertain_min=100)) == 60
    assert open_ratio(SimpleNamespace(facing_min=100, sunny_min=0, uncertain_min=100)) is None
    assert open_ratio(SimpleNamespace(facing_min=0, sunny_min=0, uncertain_min=0)) is None


# ---------- D-049 정확도 ----------


def test_refraction_lifts_the_sun_near_the_horizon_only():
    from app.sunlight import refraction_deg

    assert 0.45 < refraction_deg(0.0) < 0.6  # 지평선 근처 약 0.5°
    assert refraction_deg(45.0) < 0.02
    assert refraction_deg(89.0) == 0.0


def test_sun_times_match_an_independent_reference():
    """수원(37.30, 127.01) 동지. pvlib SPA(팀 검증): 일출 07:42, 남중 12:29, 일몰 17:17."""
    from datetime import timedelta
    from zoneinfo import ZoneInfo

    from app.sunlight import sun_position

    kst = ZoneInfo("Asia/Seoul")
    start = datetime(2026, 12, 21, tzinfo=kst)
    minutes = [start + timedelta(minutes=m) for m in range(24 * 60)]
    alt = [sun_position(t, 37.30, 127.01)[0] for t in minutes]
    # 해의 윗가장자리가 보이는 순간: 중심의 겉보기 고도 ≈ -0.27° (시반경)
    up = [t for t, a in zip(minutes, alt, strict=True) if a >= -0.27]
    noon = minutes[max(range(len(alt)), key=alt.__getitem__)]

    def near(t, hh, mm, tol):
        return abs((t - start.replace(hour=hh, minute=mm)).total_seconds()) <= tol * 60

    assert near(up[0], 7, 42, 2) and near(up[-1], 17, 17, 2) and near(noon, 12, 29, 1)


def test_missing_height_uses_the_fitted_floor_model(cfg):
    from app.sunlight import _height

    b = box("x", 0, 0, 1, 1, height=None, floors=4)
    assert _height(b, cfg) == (4 * cfg.floor_height_m + cfg.estimate_base_m, True)
    assert round(4 * cfg.floor_height_m + cfg.estimate_base_m, 1) == 12.6
