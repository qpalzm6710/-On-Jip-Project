"""D-048: 계절별 환기 시작 온도(적응형 쾌적 범위)와 기상청 ASOS 일자료."""

from datetime import UTC, date, datetime

import pytest
from app.context.builder import outdoor_mean
from app.domain.enums import ActionCode as A
from app.domain.enums import EnvKey as K
from app.domain.enums import Mode, Quality
from app.domain.enums import ReasonCode as R
from app.domain.env import OutdoorMean
from app.domain.regions import Region
from app.providers.kma_asos import parse_daily_means
from app.rules.engine import comfort_band, evaluate, ventilation_start_c
from test_rules_wp4 import NOW, change, indoor, rules, snapshot  # noqa: F401

SUWON = Region(
    dong_code="4111156000",
    sido="경기도",
    sigungu="수원시장안구",
    eupmyeondong="파장동",
    nx=60,
    ny=121,
    lon=127.0,
    lat=37.3,
)


def mean(value, quality=Quality.VALID):
    return OutdoorMean(
        value=value if quality != Quality.MISSING else None,
        source="kma.asos.kma_sfcdd3",
        station=119,
        days_used=7,
        observed_at=NOW if quality != Quality.MISSING else None,
        fetched_at=NOW,
        quality=quality,
        mode=Mode.LIVE,
    )


# ---------- 쾌적 범위와 환기 시작 온도 ----------


def test_band_matches_the_team_example(rules):  # noqa: F811
    """팀 조사 문서의 예: 7일 평균 10.13℃ → 쾌적 범위 17.4~24.4℃."""
    lower, upper = comfort_band(10.13, rules.adaptive_ventilation)
    assert (round(lower, 1), round(upper, 1)) == (17.4, 24.4)


@pytest.mark.parametrize(
    ("value", "quality", "start", "used"),
    [
        (10.13, Quality.VALID, 24.44, True),  # 선선한 철: 26℃보다 낮춘다
        (25.0, Quality.VALID, 26.0, False),  # 한여름: 상한(29.05)이 26℃보다 높아도 올리지 않는다
        (5.0, Quality.VALID, 26.0, False),  # 모델 적용 범위(10~33.5℃) 밖
        (None, Quality.MISSING, 26.0, False),  # 자료 없음 → 고정 기준
        (10.13, Quality.STALE, 26.0, False),  # 오래된 자료는 쓰지 않는다
    ],
)
def test_ventilation_start(snapshot, rules, value, quality, start, used):  # noqa: F811
    snapshot.outdoor_mean_7d = mean(value, quality)
    got, adaptive = ventilation_start_c(snapshot, rules)
    assert round(got, 2) == start and adaptive is used


def test_cool_season_ventilates_below_26(snapshot, indoor, rules):  # noqa: F811
    """선선한 철에는 집 안 25℃도 환기를 권한다(바깥이 충분히 시원하고 건조할 때)."""
    indoor.temperature_c = 25.0
    change(snapshot, K.TEMP_C, value=25.0 - rules.ventilate_temp_margin_c - 5)
    assert (
        evaluate(snapshot, indoor, rules, NOW).action_code != A.VENTILATE
    )  # 고정 기준이면 26℃ 미만
    snapshot.outdoor_mean_7d = mean(10.13)
    result = evaluate(snapshot, indoor, rules, NOW)
    assert result.action_code == A.VENTILATE
    assert R.OUTDOOR_COOLER in result.reason_codes


def test_summer_does_not_raise_the_start_above_26(snapshot, indoor, rules):  # noqa: F811
    """한여름 상한(29℃대)으로 올리면 28℃ 냉방 기준이 먼저 걸려 무료 환기를 놓친다. 올리지 않는다."""
    indoor.temperature_c = 28.5
    change(snapshot, K.TEMP_C, value=28.5 - rules.ventilate_temp_margin_c - 1)
    snapshot.outdoor_mean_7d = mean(25.0)
    assert evaluate(snapshot, indoor, rules, NOW).action_code == A.VENTILATE


def test_disabled_config_keeps_fixed_rule(snapshot, indoor, rules):  # noqa: F811
    off = rules.model_copy(
        update={
            "adaptive_ventilation": rules.adaptive_ventilation.model_copy(update={"enabled": False})
        }
    )
    snapshot.outdoor_mean_7d = mean(10.13)
    assert ventilation_start_c(snapshot, off) == (off.ventilate_indoor_min_c, False)


# ---------- ASOS 일자료 해석 ----------


def _line(day, stn, ta_avg):
    # 첫 두 열 TM·STN, 일평균기온 TA_AVG 는 11번째 열 (docs/vendor/기상청_API허브_확인내용.md 5절)
    cols = [day, str(stn)] + ["0.0"] * 8 + [ta_avg] + ["12.7", "-0.6"]
    return " ".join(cols)


def test_parse_daily_means_reads_the_11th_column():
    text = "\n".join(
        [
            "#START7777",
            "# TM STN ... TA_AVG ...",
            _line("20261110", 119, "6.3"),
            _line("20261111", 119, "-9.0"),  # 결측 표시
            _line("20261112", 108, "9.3"),  # 다른 지점
            "짧은 줄",
            _line("20261113", 119, "11.9"),
            "#7777END",
        ]
    )
    assert parse_daily_means(text, 119) == {
        date(2026, 11, 10): 6.3,
        date(2026, 11, 11): None,
        date(2026, 11, 13): 11.9,
    }


# ---------- 스냅숏 ----------


class FakeAsos:
    def __init__(self, means):
        self.means = means
        self.calls = []

    async def daily_means(self, station, last_day, days):
        self.calls.append((station, last_day, days))
        return self.means, NOW


TEAM_WEEK = {
    date(2026, 11, d): v
    for d, v in zip(range(10, 17), (6.3, 8.5, 9.3, 11.9, 11.0, 11.8, 12.1), strict=True)
}


async def test_outdoor_mean_for_suwon(rules):  # noqa: F811
    now = datetime(2026, 11, 17, 3, 0, tzinfo=UTC)  # 한국 11-17 12:00
    asos = FakeAsos(TEAM_WEEK)
    result = await outdoor_mean(asos, SUWON, Mode.LIVE, rules, now)
    assert asos.calls == [(119, date(2026, 11, 16), 7)]
    assert result.quality == Quality.VALID and result.value == 10.13  # 팀 문서의 7일 평균
    assert (result.first_day, result.last_day, result.days_used) == ("2026-11-10", "2026-11-16", 7)


async def test_outdoor_mean_needs_a_known_station_and_live_mode(rules):  # noqa: F811
    asos = FakeAsos(TEAM_WEEK)
    other = SUWON.model_copy(update={"sigungu": "서울특별시종로구"})  # 설정에 없는 시군구
    assert await outdoor_mean(asos, other, Mode.LIVE, rules, NOW) is None
    assert await outdoor_mean(asos, SUWON, Mode.DEMO, rules, NOW) is None
    assert await outdoor_mean(None, SUWON, Mode.LIVE, rules, NOW) is None
    assert asos.calls == []


async def test_too_few_days_is_missing_not_guessed(rules):  # noqa: F811
    now = datetime(2026, 11, 17, 3, 0, tzinfo=UTC)
    few = {d: (v if i < 3 else None) for i, (d, v) in enumerate(TEAM_WEEK.items())}
    result = await outdoor_mean(FakeAsos(few), SUWON, Mode.LIVE, rules, now)
    assert result.quality == Quality.MISSING and result.value is None and result.days_used == 3


async def test_every_gyeonggi_district_has_a_station(rules):  # noqa: F811
    """D-083: 경기도의 모든 시군구가 지점을 찾고, 구 이름이 시 이름보다 먼저 맞는다."""
    from pathlib import Path

    from app.domain.regions import RegionRegistry

    root = Path(__file__).resolve().parents[2]
    registry = RegionRegistry.from_csv(root / "data" / "reference" / "gyeonggi_dong_grid.csv")
    stations = rules.adaptive_ventilation.stations
    districts = {r.sigungu for r in registry._by_code.values()}
    assert len(districts) >= 40
    found = {
        d: next((stn for name, stn in stations.items() if d.startswith(name)), None)
        for d in districts
    }
    assert [d for d, stn in found.items() if stn is None] == []
    assert found["수원시장안구"] == 119
    assert (found["성남시분당구"], found["성남시수정구"]) == (119, 108)
    assert (found["부천시오정구"], found["부천시원미구"]) == (108, 112)
    assert (found["파주시"], found["이천시"]) == (99, 203)
    assert (found["양평군"], found["동두천시"]) == (202, 98)
    prefixes = rules.indoor_estimate.sigungu_prefixes
    assert [d for d in districts if not any(d.startswith(p) for p in prefixes)] == []

    asos = FakeAsos(TEAM_WEEK)
    paju = SUWON.model_copy(update={"sigungu": "파주시"})
    await outdoor_mean(asos, paju, Mode.LIVE, rules, NOW)
    assert asos.calls[0][0] == 99
