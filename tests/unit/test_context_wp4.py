"""WP4 staleness, concurrency, missing values and error isolation."""

import asyncio
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from app.context.builder import apply_staleness, build_snapshot, indoor_quality
from app.domain.enums import AIR_KEYS, WEATHER_KEYS, DataStatus, DemoScenario, Mode, Quality
from app.domain.env import IndoorReading
from app.domain.regions import Region
from app.providers.fixtures import DemoAirProvider, DemoWeatherProvider
from app.rules.engine import load_rules

NOW = datetime(2026, 10, 26, tzinfo=UTC)


@pytest.fixture
def rules():
    return load_rules(Path(__file__).resolve().parents[2] / "config/rules_v0.yaml")


@pytest.fixture
def region():
    return Region(
        dong_code="test",
        sido="경기도",
        sigungu="시험시",
        eupmyeondong="시험동",
        nx=60,
        ny=120,
        lon=127,
        lat=37,
    )


@pytest.mark.parametrize("source", ["kma", "airkorea"])
@pytest.mark.parametrize("over", [0, 1])
async def test_age_boundary_preserves_times(rules, region, source, over):
    provider = (DemoWeatherProvider if source == "kma" else DemoAirProvider)(
        DemoScenario.VENTILATE_OK
    )
    limit = getattr(rules.stale_after_min, source)
    at = NOW - timedelta(minutes=limit + over)
    result = await provider.get_current(region, at)
    # demo fixtures stamp the top of the hour; pin the observation time under test explicitly
    value = next(iter(result.values.values())).model_copy(
        update={"observed_at": at, "fetched_at": at}
    )
    aged = apply_staleness(value, NOW, limit)
    assert aged.quality == (Quality.STALE if over else Quality.VALID)
    assert aged.observed_at == value.observed_at
    assert aged.fetched_at == value.fetched_at
    assert value.quality == Quality.VALID
    for quality in (Quality.MISSING, Quality.SUSPECT):
        invalid = value.model_copy(update={"quality": quality, "value": None})
        assert apply_staleness(invalid, NOW, limit).quality == quality


@pytest.mark.parametrize("over", [0, 1])
def test_indoor_boundary(rules, over):
    indoor = IndoorReading(
        observation_id=None,
        temperature_c=25,
        source="manual",
        observed_at=NOW - timedelta(minutes=rules.stale_after_min.indoor_manual + over),
        entered_at=NOW,
        mode=Mode.LIVE,
    )
    assert indoor_quality(indoor, rules, NOW) == (Quality.STALE if over else Quality.VALID)


async def test_unknown_region(rules):
    weather, air = AsyncMock(), AsyncMock()
    result = await build_snapshot(None, Mode.LIVE, weather, air, rules, NOW)
    weather.get_current.assert_not_called()
    air.get_current.assert_not_called()
    assert result.dong_code is None and result.grid is None and result.station is None
    assert result.data_status == DataStatus.INSUFFICIENT and result.errors == []
    assert len(result.values) == len(WEATHER_KEYS) + len(AIR_KEYS)
    assert all(
        v.quality == Quality.MISSING and v.value is None and v.source == "unavailable"
        for v in result.values.values()
    )


@pytest.mark.parametrize("fail_weather,fail_air", [(True, False), (False, True), (True, True)])
async def test_exceptions_become_missing(rules, region, fail_weather, fail_air):
    weather = AsyncMock()
    air = AsyncMock()
    weather.get_current.return_value = await DemoWeatherProvider(
        DemoScenario.VENTILATE_OK
    ).get_current(region, NOW)
    air.get_current.return_value = await DemoAirProvider(DemoScenario.VENTILATE_OK).get_current(
        region, NOW
    )
    if fail_weather:
        weather.get_current.side_effect = RuntimeError("private upstream detail")
    if fail_air:
        air.get_current.side_effect = TimeoutError("private upstream detail")
    result = await build_snapshot(region, Mode.DEMO, weather, air, rules, NOW)
    assert len(result.errors) == int(fail_weather) + int(fail_air)
    assert all(error.error_type == "upstream_unavailable" for error in result.errors)
    assert "private upstream detail" not in result.model_dump_json()
    for keys, failed in ((WEATHER_KEYS, fail_weather), (AIR_KEYS, fail_air)):
        assert all(
            result.values[k].quality == (Quality.MISSING if failed else Quality.VALID) for k in keys
        )
    assert result.data_status == (
        DataStatus.INSUFFICIENT if fail_weather and fail_air else DataStatus.PARTIAL
    )


async def test_concurrent_and_source_age(rules, region):
    started = {name: asyncio.Event() for name in ("weather", "air")}

    async def weather_call(region, now):
        started["weather"].set()
        await started["air"].wait()
        at = now - timedelta(minutes=rules.stale_after_min.kma + 1)
        result = await DemoWeatherProvider(DemoScenario.VENTILATE_OK).get_current(region, at)
        result.values = {
            k: v.model_copy(
                update={"source": "kma.operation", "mode": Mode.LIVE, "observed_at": at}
            )
            for k, v in result.values.items()
        }
        return result

    async def air_call(region, now):
        started["air"].set()
        await started["weather"].wait()
        result = await DemoAirProvider(DemoScenario.VENTILATE_OK).get_current(region, now)
        result.values = {
            k: v.model_copy(update={"source": "airkorea.operation", "mode": Mode.LIVE})
            for k, v in result.values.items()
        }
        return result

    weather, air = AsyncMock(), AsyncMock()
    weather.get_current.side_effect = weather_call
    air.get_current.side_effect = air_call
    result = await asyncio.wait_for(build_snapshot(region, Mode.LIVE, weather, air, rules, NOW), 5)
    assert result.data_status == DataStatus.PARTIAL
    assert all(result.values[k].quality == Quality.STALE for k in WEATHER_KEYS)
    assert all(result.values[k].quality == Quality.VALID for k in AIR_KEYS)
    assert all(
        result.values[k].observed_at == NOW - timedelta(minutes=rules.stale_after_min.kma + 1)
        for k in WEATHER_KEYS
    )


async def test_live_rejects_demo_values(rules, region):
    result = await build_snapshot(
        region,
        Mode.LIVE,
        DemoWeatherProvider(DemoScenario.VENTILATE_OK),
        DemoAirProvider(DemoScenario.VENTILATE_OK),
        rules,
        NOW,
    )
    assert result.data_status == DataStatus.INSUFFICIENT
    assert all(v.value is None and v.mode == Mode.LIVE for v in result.values.values())
