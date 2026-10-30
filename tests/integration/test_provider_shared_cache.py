"""Separate app/engine objects share observations, leases and daily call budgets."""

import asyncio
import json
import secrets
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
from app.db.models import DongStationMapping, ProviderCache, ProviderCallLog
from app.domain.enums import Mode, ProviderErrorType
from app.domain.regions import Region
from app.main import create_app
from app.providers.airkorea import AIR_OPERATION
from app.providers.cache import DailyLimitExceeded
from app.providers.kma import BASE_URL
from app.settings import Settings
from sqlalchemy import func, select, update

FIXTURES = Path(__file__).resolve().parents[2] / "data/fixtures"
NOW = datetime(2026, 10, 26, 6, 15, tzinfo=UTC)
REGION = Region(
    dong_code="4111156000",
    sido="경기도",
    sigungu="수원시장안구",
    eupmyeondong="파장동",
    nx=55,
    ny=127,
    lon=127,
    lat=37,
)


@pytest.fixture
async def apps(tmp_path, monkeypatch):
    for key in ("SESSION_SECRET", "AIRKOREA_SERVICE_KEY", "KMA_SERVICE_KEY"):
        monkeypatch.setenv(key, secrets.token_urlsafe(32))
    settings = Settings(APP_MODE="live", DATABASE_URL=f"sqlite:///{tmp_path / 'shared.db'}")
    instances = [create_app(settings), create_app(settings)]
    with instances[0].state.session_factory() as db:
        db.add(
            DongStationMapping(
                dong_code=REGION.dong_code,
                mode="live",
                station_name="종로구",
                station_addr=None,
                distance_km=1,
                tm_x=None,
                tm_y=None,
                coord_system="test",
                source="test",
                resolved_at=NOW,
            )
        )
        db.commit()
    yield instances
    for app in instances:
        for provider in app.state.live_providers():
            await provider.aclose()
        app.state.engine.dispose()


def routes(mock):
    weather = json.loads((FIXTURES / "kma/ncst.json").read_text(encoding="utf-8-sig"))
    air = json.loads((FIXTURES / "airkorea/air_normal.json").read_text(encoding="utf-8-sig"))
    return (
        mock.get(BASE_URL + "/getUltraSrtNcst").respond(json=weather),
        mock.get("https://apis.data.go.kr/B552584/ArpltnInforInqireSvc/" + AIR_OPERATION).respond(
            json=air
        ),
    )


def call_count(app):
    with app.state.session_factory() as db:
        return db.scalar(select(func.count()).select_from(ProviderCallLog))


async def test_two_apps_same_dong_share_both_caches_and_original_timestamps(apps, respx_mock):
    weather_route, air_route = routes(respx_mock)
    first = [await p.get_current(REGION, NOW) for p in apps[0].state.live_providers()]
    assert call_count(apps[0]) == 2
    second = [await p.get_current(REGION, NOW) for p in apps[1].state.live_providers()]
    assert call_count(apps[1]) == 2
    assert weather_route.call_count == air_route.call_count == 1
    for original, cached in zip(first, second, strict=True):
        assert original.error is None and cached.error is None
        assert not original.cache_hit and cached.cache_hit
        assert original.values == cached.values


@pytest.mark.parametrize("index", [0, 1])
async def test_two_apps_concurrent_miss_is_one_http_call(apps, respx_mock, index):
    route = routes(respx_mock)[index]
    payload = route.return_value.json()

    async def delayed(request):
        await asyncio.sleep(0.08)
        return httpx.Response(200, json=payload)

    route.mock(side_effect=delayed)
    providers = [app.state.live_providers()[index] for app in apps]
    results = await asyncio.gather(*(p.get_current(REGION, NOW) for p in providers))
    assert all(result.error is None for result in results)
    assert sum(result.cache_hit for result in results) == 1
    assert route.call_count == call_count(apps[0]) == 1


async def test_air_quota_stops_new_call_but_serves_cache(apps, respx_mock):
    route = routes(respx_mock)[1]
    first = apps[0].state.live_providers()[1]
    second = apps[1].state.live_providers()[1]
    first._daily_call_limit = second._daily_call_limit = 1
    assert (await first.get_current(REGION, NOW)).error is None
    assert (await second.get_current(REGION, NOW)).cache_hit
    with apps[0].state.session_factory() as db:
        db.execute(
            update(ProviderCache).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        db.commit()
    result = await second.get_current(REGION, NOW)
    assert result.error.error_type == ProviderErrorType.QUOTA_EXCEEDED
    assert all(v.value is None for v in result.values.values())
    assert route.call_count == call_count(apps[0]) == 1


async def test_atomic_quota_reservations_across_apps_and_kst_day(apps):
    caches = [app.state.live_providers()[1]._cache for app in apps]
    today = (
        datetime.now(UTC)
        .astimezone(timezone(timedelta(hours=9)))
        .replace(hour=0, minute=0, second=0, microsecond=0)
        .astimezone(UTC)
    )
    with apps[0].state.session_factory() as db:
        db.add(
            ProviderCallLog(
                provider="airkorea",
                mode="live",
                operation="old",
                called_at=today - timedelta(microseconds=1),
                success=True,
            )
        )
        db.commit()

    async def reserve(cache):
        try:
            async with cache.call_slot(1):
                await asyncio.sleep(0.04)
                return True
        except DailyLimitExceeded:
            return False

    assert sorted(await asyncio.gather(*(reserve(cache) for cache in caches))) == [False, True]
    assert call_count(apps[0]) == 2


@pytest.mark.parametrize("index", [0, 1])
async def test_http_deadline_retries_only_once_and_never_caches_failure(apps, respx_mock, index):
    route = routes(respx_mock)[index]

    started = []

    async def slow(request):
        started.append(True)
        await asyncio.sleep(1)
        raise AssertionError("HTTP deadline must cancel this call")

    route.mock(side_effect=slow)
    provider = apps[0].state.live_providers()[index]
    provider._http_timeout_s = 0.01
    result = await provider.get_current(REGION, NOW)
    assert result.error.error_type == ProviderErrorType.UPSTREAM_UNAVAILABLE
    assert len(started) == call_count(apps[0]) == 2
    with apps[0].state.session_factory() as db:
        assert all(row.payload is None for row in db.scalars(select(ProviderCache)))


async def test_total_deadline_counts_cancelled_air_call(apps, respx_mock):
    route = routes(respx_mock)[1]

    async def slow(request):
        await asyncio.sleep(1)
        raise AssertionError("overall deadline must cancel the call")

    route.mock(side_effect=slow)
    provider = apps[0].state.live_providers()[1]
    provider._request_timeout_s = 0.02
    result = await provider.get_current(REGION, NOW)
    assert result.error.error_type == ProviderErrorType.UPSTREAM_UNAVAILABLE
    assert call_count(apps[0]) == 1
    with apps[0].state.session_factory() as db:
        assert all(row.lock_owner is None for row in db.scalars(select(ProviderCache)))


async def test_expired_lease_recovers_and_old_owner_cannot_unlock_successor(apps):
    cache = apps[0].state.live_providers()[1]._cache
    successor = apps[1].state.live_providers()[1]._cache
    previous_lock = cache.lock("recovery")
    await previous_lock.__aenter__()
    try:
        with apps[0].state.session_factory() as db:
            db.execute(
                update(ProviderCache)
                .where(ProviderCache.key == cache._key("recovery"))
                .values(lock_expires_at=datetime.now(UTC) - timedelta(seconds=1))
            )
            db.commit()
        async with successor.lock("recovery") as owner:
            await previous_lock.__aexit__(None, None, None)
            with apps[0].state.session_factory() as db:
                assert db.get(ProviderCache, cache._key("recovery")).lock_owner == owner
    finally:
        await previous_lock.__aexit__(None, None, None)


def test_server_provider_defaults_are_bounded(monkeypatch):
    settings = Settings(APP_MODE=Mode.LIVE)
    assert settings.http_timeout_s == 5
    assert settings.http_max_retries == 1
    assert settings.provider_request_timeout_s == 20
    assert settings.airkorea_daily_call_limit == 400
    assert settings.kma_daily_call_limit == 0
