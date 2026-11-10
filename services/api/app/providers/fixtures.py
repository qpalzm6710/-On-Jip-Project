"""Demo scenario providers (design 19.3).

Contract:
    get_scenario(s: DemoScenario) -> ScenarioDef
    DemoWeatherProvider(scenario).get_current(region, now) -> WeatherResult (source="demo")
    DemoAirProvider(scenario).get_current(region, now) -> AirResult
    DemoForecastProvider(scenario).get_forecast(region, now) -> ForecastResult (source="demo")
ScenarioDef has: id, label, description, flags: DemoFlags, indoor_temp_c: float | None,
    indoor_humidity_pct: float | None, living_hour_kst: int | None (D-036).
All numbers below are synthetic scenario data, not rule thresholds.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from app.context.builder import UNITS
from app.domain.enums import AIR_KEYS, WEATHER_KEYS, DemoScenario, EnvKey, Mode, Quality
from app.domain.env import (
    AirResult,
    EnvValue,
    ForecastHour,
    ForecastResult,
    GridRef,
    RegionContext,
    Shelter,
    StationRef,
    WeatherResult,
)
from app.domain.recommendation import DemoFlags
from app.domain.regions import Region
from app.providers.ggclimate import INDICATOR


@dataclass(frozen=True)
class ScenarioDef:
    id: DemoScenario
    label: str
    description: str
    flags: DemoFlags
    indoor_temp_c: float | None
    # D-036: 생활 카드 시연 장면용. 실내 습도와, 생활 카드의 시간대 판단에 쓸 '장면의 시(時)'.
    # 장면의 시는 빨래(아침)·밤 카드가 시연하는 실제 시각과 무관하게 나오게 할 뿐이고,
    # 화면에 보이는 시각은 모두 실제 시각 기준이다.
    indoor_humidity_pct: float | None = None
    living_hour_kst: int | None = None


def get_scenario(s: DemoScenario) -> ScenarioDef:
    s = DemoScenario(s)
    labels = {
        DemoScenario.VENTILATE_OK: (
            "1단계 창문 환기 골든타임",
            "집 안 28°, 바깥 20°. 창문을 열어 요금 없이 식히는 시연입니다.",
        ),
        DemoScenario.BLOCK_HEAT: (
            "2단계 열기 유입 차단",
            "집 안 27°, 바깥 31°. 창문을 닫고 햇빛을 가리는 시연입니다.",
        ),
        DemoScenario.COOLING_REQUIRED: (
            "3단계 필수 냉방",
            "집 안 28.5°, 바깥 31°. 환기로는 식지 않아 냉방을 권하는 시연입니다.",
        ),
        DemoScenario.HEAT_GUARDRAIL: (
            "4단계 폭염 안전 가드레일",
            "집 안 30.5°. 절감보다 건강을 먼저 안내합니다. "
            "냉방기를 '있어요'로 등록한 가구에서 냉방 권고가 보입니다.",
        ),
        DemoScenario.SHELTER_NEEDED: (
            "4단계 무더위쉼터 안내",
            "집 안 31°. 냉방기 보유 여부와 무관하게 쉼터 안내를 보여 주는 시연입니다.",
        ),
        DemoScenario.RAIN_BLOCK: ("비로 환기 보류", "비가 내려 창문을 닫는 시연입니다."),
        DemoScenario.DUST_BLOCK: ("미세먼지로 환기 보류", "대기질이 나빠 창문을 닫는 시연입니다."),
        DemoScenario.HEAT_ALERT: (
            "폭염 특보 (플래그 시연)",
            "특보를 받았다고 가정한 시연입니다. 4단계 판단 기준을 거치지 않습니다.",
        ),
        DemoScenario.COLD_ALERT: ("한파 주의", "시연용 한파 플래그로 난방을 우선 안내합니다."),
        DemoScenario.NO_INDOOR: ("실내 정보 없음", "실내 온도 대신 체감을 확인하는 시연입니다."),
        DemoScenario.LAUNDRY_OK: (
            "생활: 빨래 널기 좋은 날",
            "아침 장면. 앞으로 6시간 비 소식이 없고 공기가 눅눅하지 않은 날의 빨래 안내입니다.",
        ),
        DemoScenario.LAUNDRY_RAIN: (
            "생활: 비 예보가 있는 날",
            "아침 장면. 몇 시간 뒤 비 예보가 있어 빨래를 미루라고 안내합니다.",
        ),
        DemoScenario.TROPICAL_NIGHT: (
            "생활: 밤새 식지 않는 밤",
            "밤 장면. 예보 기온이 25° 아래로 내려가지 않습니다. "
            "냉방기를 '있어요'로 등록한 가구에는 설정온도 안내가 보입니다.",
        ),
        DemoScenario.NIGHT_VENT_LATER: (
            "생활: 곧 시원해지는 밤",
            "밤 장면. 몇 시간 뒤 바깥이 집 안보다 시원해지는 때를 미리 알려 줍니다.",
        ),
        DemoScenario.HUMID_DAY: (
            "생활: 눅눅한 날",
            "집 안 습도 78%, 바깥도 눅눅한 날. 환기 대신 제습을 안내하고 빨래는 미루라고 합니다.",
        ),
        DemoScenario.WINTER_CONDENSATION: (
            "생활: 겨울 결로",
            "바깥 -5°, 집 안 20°·습도 60%. 벽과 창에 물이 맺히기 쉬운 상황의 환기 안내입니다. "
            "난방은 권하지 않습니다.",
        ),
    }
    label, description = labels[s]
    return ScenarioDef(
        s,
        label,
        description,
        DemoFlags(
            heat_alert=s == DemoScenario.HEAT_ALERT,
            cold_alert=s == DemoScenario.COLD_ALERT,
            cooling_unavailable=s == DemoScenario.SHELTER_NEEDED,
        ),
        None if s == DemoScenario.NO_INDOOR else _DEMO_INDOOR_C.get(s, 28.0),
        _DEMO_INDOOR_RH.get(s),
        _DEMO_LIVING_HOUR.get(s),
    )


def list_scenarios() -> list[ScenarioDef]:
    return [get_scenario(s) for s in DemoScenario]


def demo_observed_at(now: datetime) -> datetime:
    """Synthetic demo observations are stamped at the top of the hour so refreshes within the
    hour see identical inputs (recommendation reuse) while staying fresh."""
    return now.replace(minute=0, second=0, microsecond=0)


# 시연용 합성 값이다. 규칙 임계값이 아니다(임계값은 config/rules_v0.yaml 에만 있다).
# 각 시나리오가 4단계 중 어디에 걸리는지는 엔진이 정한다. 아래는 그 입력일 뿐이다.
_DEMO_TEMP_C = {
    DemoScenario.BLOCK_HEAT: 31.0,
    DemoScenario.COOLING_REQUIRED: 31.0,
    DemoScenario.HEAT_GUARDRAIL: 33.0,
    DemoScenario.SHELTER_NEEDED: 33.0,
    DemoScenario.HEAT_ALERT: 34.0,
    DemoScenario.COLD_ALERT: -8.0,
    DemoScenario.LAUNDRY_OK: 23.0,
    DemoScenario.LAUNDRY_RAIN: 23.0,
    DemoScenario.TROPICAL_NIGHT: 27.5,
    DemoScenario.NIGHT_VENT_LATER: 27.0,
    DemoScenario.HUMID_DAY: 25.0,
    DemoScenario.WINTER_CONDENSATION: -5.0,
}
_DEMO_HUMIDITY_PCT = {
    DemoScenario.LAUNDRY_OK: 55.0,
    DemoScenario.LAUNDRY_RAIN: 60.0,
    DemoScenario.TROPICAL_NIGHT: 75.0,
    DemoScenario.NIGHT_VENT_LATER: 60.0,
    DemoScenario.HUMID_DAY: 92.0,
}
_DEMO_INDOOR_RH = {
    DemoScenario.HUMID_DAY: 78.0,
    DemoScenario.WINTER_CONDENSATION: 60.0,
}
# 생활 카드의 시간대 판단에 쓸 '장면의 시(時)'. 아침 9시 / 낮 2시 / 밤 9시.
_DEMO_LIVING_HOUR = {
    DemoScenario.LAUNDRY_OK: 9,
    DemoScenario.LAUNDRY_RAIN: 9,
    DemoScenario.HUMID_DAY: 14,
    DemoScenario.WINTER_CONDENSATION: 9,
    DemoScenario.TROPICAL_NIGHT: 21,
    DemoScenario.NIGHT_VENT_LATER: 21,
}
# 시간에 따라 변하는 시연 예보(앞으로 1~6시간). 없는 항목은 지금 값이 이어진다.
_DEMO_FORECAST = {
    DemoScenario.LAUNDRY_RAIN: {
        "pty": [0.0, 0.0, 1.0, 1.0, 1.0, 0.0],
        "humidity_pct": [60.0, 70.0, 85.0, 90.0, 90.0, 85.0],
    },
    DemoScenario.TROPICAL_NIGHT: {"temp_c": [27.0, 26.5, 26.5, 26.0, 26.0, 25.5]},
    DemoScenario.NIGHT_VENT_LATER: {"temp_c": [26.5, 26.0, 25.0, 24.5, 24.0, 23.5]},
}
_DEMO_INDOOR_C = {
    DemoScenario.LAUNDRY_OK: 25.0,
    DemoScenario.LAUNDRY_RAIN: 25.0,
    DemoScenario.TROPICAL_NIGHT: 27.0,
    DemoScenario.NIGHT_VENT_LATER: 27.0,
    DemoScenario.HUMID_DAY: 26.5,
    DemoScenario.WINTER_CONDENSATION: 20.0,
    DemoScenario.BLOCK_HEAT: 27.0,
    DemoScenario.COOLING_REQUIRED: 28.5,
    DemoScenario.HEAT_GUARDRAIL: 30.5,
    DemoScenario.SHELTER_NEEDED: 31.0,
    DemoScenario.HEAT_ALERT: 31.0,
    DemoScenario.COLD_ALERT: 15.0,
}


def _values(scenario: DemoScenario, keys: tuple[EnvKey, ...], now: datetime):
    data = {
        EnvKey.TEMP_C: _DEMO_TEMP_C.get(scenario, 20.0),
        EnvKey.HUMIDITY_PCT: _DEMO_HUMIDITY_PCT.get(scenario, 50.0),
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


DEMO_FORECAST_HOURS = 6


class DemoForecastProvider:
    """시연용 예보 (D-032). 지금의 시연 값이 6시간 동안 그대로 이어진다고 둔 합성 값이다.

    실제 예보가 아니다. source 는 "demo"이고 화면 상단 알약이 '시연 데이터'임을 밝힌다.
    시간에 따라 변하는 시연 예보는 `_DEMO_FORECAST` 가 장면별로 정한다(D-036).
    """

    def __init__(self, scenario: DemoScenario):
        self.scenario = DemoScenario(scenario)

    async def get_forecast(self, region: Region, now: datetime) -> ForecastResult:
        issued = demo_observed_at(now)
        current = {k: v.value for k, v in _values(self.scenario, WEATHER_KEYS, now).items()}
        flat = {
            "temp_c": current[EnvKey.TEMP_C],
            "humidity_pct": current[EnvKey.HUMIDITY_PCT],
            "pty": current[EnvKey.PTY],
            "wind_ms": current[EnvKey.WIND_MS],
        }
        series = _DEMO_FORECAST.get(self.scenario, {})
        return ForecastResult(
            hours=[
                ForecastHour(
                    valid_at=issued + timedelta(hours=offset),
                    **{k: series[k][offset - 1] if k in series else v for k, v in flat.items()},
                )
                for offset in range(1, DEMO_FORECAST_HOURS + 1)
            ],
            source="demo",
            issued_at=issued,
            fetched_at=issued,
            quality=Quality.VALID,
            mode=Mode.DEMO,
            grid=GridRef(nx=region.nx, ny=region.ny),
        )


class DemoRegionProvider:
    """시연용 지역 열환경·무더위쉼터 (D-027).

    demo 모드는 외부 키 없이 돌아야 하므로 경기기후플랫폼을 호출하지 않는다. 대신 화면 구성을
    그대로 보여 줄 수 있는 합성 값을 준다. 모든 값의 source 는 "demo"이고 화면 상단 알약이
    '시연 데이터'임을 밝힌다. live 는 이 provider 를 쓰지 않는다(main._region_provider).

    등급 방향은 live 와 똑같이 "unconfirmed" 다. 시연에서도 '기준 확인 중' 배지를 그대로
    보여 주어, 아직 확인되지 않은 기준을 확정된 것처럼 설명하지 않는다.
    """

    def __init__(self, status: str = "완료") -> None:
        self._status = status

    def status(self) -> str:
        return self._status

    async def get_context(self, region: Region) -> RegionContext | None:
        return RegionContext(
            dong_code=region.dong_code,
            indicator=INDICATOR,
            layer_name="demo",
            value=7.0,
            unit="등급(1~10)",
            base_year=None,
            direction="unconfirmed",
            source="demo",
            fetched_at=datetime.now(UTC),
            sample_count=21,
            nodata_count=4,
            summary_method="median",
            value_min=3.0,
            value_max=9.0,
        )

    async def get_home_context(
        self, region: Region, lon: float, lat: float
    ) -> RegionContext | None:
        """시연용 '우리 집 주변' 값. 동 요약과 다른 값이 나올 수 있음을 보여 주는 합성 값이다."""
        context = await self.get_context(region)
        return context.model_copy(
            update={"value": 8.0, "sample_count": 8, "nodata_count": 1, "value_min": 6.0}
        )

    async def get_shelters(self, region: Region, limit: int = 3) -> list[Shelter]:
        return [
            Shelter(
                name="시연 경로당",
                road_address="경기도 시험시 시험동 시험로 1",
                facility_type="경로당",
                aircon_count=2,
                capacity=30,
                night_open=True,
                holiday_open=False,
                manager_name="시험동 주민센터",
                manager_tel="031-000-0000",
                distance_km=0.4,
                data_base_date="20261001",
            ),
            Shelter(
                name="시연 복지관",
                road_address="경기도 시험시 시험동 시험로 25",
                facility_type="사회복지관",
                aircon_count=5,
                capacity=120,
                night_open=False,
                holiday_open=True,
                manager_name="시험시 사회복지관",
                manager_tel="031-000-0001",
                distance_km=1.1,
                data_base_date="20261001",
            ),
        ][:limit]
