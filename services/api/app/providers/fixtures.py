"""Demo scenario providers (design 19.3).

Contract:
    get_scenario(s: DemoScenario) -> ScenarioDef
    DemoWeatherProvider(scenario).get_current(region, now) -> WeatherResult (source="demo")
    DemoAirProvider(scenario).get_current(region, now) -> AirResult
ScenarioDef has: id, label, description, flags: DemoFlags, indoor_temp_c: float | None.
All numbers below are synthetic scenario data, not rule thresholds.
"""

from dataclasses import dataclass
from datetime import datetime

from app.context.builder import UNITS
from app.domain.enums import AIR_KEYS, WEATHER_KEYS, DemoScenario, EnvKey, Mode, Quality
from app.domain.env import AirResult, EnvValue, GridRef, StationRef, WeatherResult
from app.domain.recommendation import DemoFlags
from app.domain.regions import Region


@dataclass(frozen=True)
class ScenarioDef:
    id: DemoScenario
    label: str
    description: str
    flags: DemoFlags
    indoor_temp_c: float | None


def get_scenario(s: DemoScenario) -> ScenarioDef:
    s = DemoScenario(s)
    labels = {
        DemoScenario.VENTILATE_OK: (
            "환기 가능",
            "바깥이 서늘하고 비·먼지·바람 조건이 좋은 시연입니다.",
        ),
        DemoScenario.RAIN_BLOCK: ("비로 환기 보류", "비가 내려 창문을 닫는 시연입니다."),
        DemoScenario.DUST_BLOCK: ("미세먼지로 환기 보류", "대기질이 나빠 창문을 닫는 시연입니다."),
        DemoScenario.HEAT_ALERT: ("폭염 주의", "시연용 폭염 플래그로 냉방을 우선 안내합니다."),
        DemoScenario.COLD_ALERT: ("한파 주의", "시연용 한파 플래그로 난방을 우선 안내합니다."),
        DemoScenario.NO_INDOOR: ("실내 정보 없음", "실내 온도 대신 체감을 확인하는 시연입니다."),
    }
    label, description = labels[s]
    return ScenarioDef(
        s,
        label,
        description,
        DemoFlags(heat_alert=s == DemoScenario.HEAT_ALERT, cold_alert=s == DemoScenario.COLD_ALERT),
        None if s == DemoScenario.NO_INDOOR else _DEMO_INDOOR_C.get(s, 28.0),
    )


def list_scenarios() -> list[ScenarioDef]:
    return [get_scenario(s) for s in DemoScenario]


def demo_observed_at(now: datetime) -> datetime:
    """Synthetic demo observations are stamped at the top of the hour so refreshes within the
    hour see identical inputs (recommendation reuse) while staying fresh."""
    return now.replace(minute=0, second=0, microsecond=0)


_DEMO_TEMP_C = {DemoScenario.HEAT_ALERT: 34.0, DemoScenario.COLD_ALERT: -8.0}
_DEMO_INDOOR_C = {DemoScenario.HEAT_ALERT: 31.0, DemoScenario.COLD_ALERT: 15.0}


def _values(scenario: DemoScenario, keys: tuple[EnvKey, ...], now: datetime):
    data = {
        EnvKey.TEMP_C: _DEMO_TEMP_C.get(scenario, 20.0),
        EnvKey.HUMIDITY_PCT: 50.0,
        EnvKey.PTY: 1.0 if scenario == DemoScenario.RAIN_BLOCK else 0.0,
        EnvKey.WIND_MS: 1.0,
        EnvKey.PM10: 110.0 if scenario == DemoScenario.DUST_BLOCK else 15.0,
        EnvKey.PM25: 55.0 if scenario == DemoScenario.DUST_BLOCK else 8.0,
        EnvKey.PM10_GRADE: 4.0 if scenario == DemoScenario.DUST_BLOCK else 1.0,
        EnvKey.PM25_GRADE: 4.0 if scenario == DemoScenario.DUST_BLOCK else 1.0,
    }
    return {
        key: EnvValue(
            key=key,
            value=data[key],
            unit=UNITS[key],
            source="demo",
            observed_at=demo_observed_at(now),
            fetched_at=demo_observed_at(now),
            quality=Quality.VALID,
            mode=Mode.DEMO,
        )
        for key in keys
    }


class DemoWeatherProvider:
    def __init__(self, scenario: DemoScenario):
        self.scenario = DemoScenario(scenario)

    async def get_current(self, region: Region, now: datetime) -> WeatherResult:
        return WeatherResult(
            values=_values(self.scenario, WEATHER_KEYS, now),
            grid=GridRef(nx=region.nx, ny=region.ny),
        )


class DemoAirProvider:
    def __init__(self, scenario: DemoScenario):
        self.scenario = DemoScenario(scenario)

    async def get_current(self, region: Region, now: datetime) -> AirResult:
        return AirResult(
            values=_values(self.scenario, AIR_KEYS, now),
            station=StationRef(
                station_name="시연 측정소", mapping_source="demo", coord_system="demo"
            ),
        )
