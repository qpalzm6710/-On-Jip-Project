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
