import asyncio

import pytest
from app.providers.cache import TTLCache


async def test_ttl_and_original_object():
    clock = [100.0]
    cache = TTLCache(3600, clock=lambda: clock[0])
    calls = 0
    original = object()

    async def loader():
        nonlocal calls
        calls += 1
        return original

    assert await cache.get_or_load("station", loader) == (original, False)
    clock[0] += 3599
    assert await cache.get_or_load("station", loader) == (original, True)
    assert calls == 1
    clock[0] += 1
    assert await cache.get_or_load("station", loader) == (original, False)
    assert calls == 2


async def test_coalesces_ten_requests_and_independent_keys():
    cache = TTLCache(3600)
    entered = asyncio.Event()
    release = asyncio.Event()
    calls = 0

    async def loader():
        nonlocal calls
        calls += 1
        entered.set()
        await release.wait()
        return "value"

    tasks = [asyncio.create_task(cache.get_or_load("a", loader)) for _ in range(10)]
    await entered.wait()

    async def other():
        return "other"

    assert await asyncio.wait_for(cache.get_or_load("b", other), 1) == ("other", False)
    release.set()
    results = await asyncio.gather(*tasks)
    assert calls == 1
    assert sum(not hit for _, hit in results) == 1
    assert cache._locks == {}


async def test_failure_does_not_return_expired_value_or_poison_lock():
    clock = [0]
    cache = TTLCache(1, clock=lambda: clock[0])
    cache.set("a", "old")
    clock[0] = 1

    async def fail():
        raise ValueError("failed")

    with pytest.raises(ValueError, match="failed"):
        await cache.get_or_load("a", fail)
    assert cache.get("a") is None
    assert cache._locks == {}


async def test_cancelled_waiter_keeps_active_lock():
    cache = TTLCache(1)
    async with cache.lock("a"):
        waiter = asyncio.create_task(cache.get_or_load("a", lambda: asyncio.sleep(0)))
        await asyncio.sleep(0)
        waiter.cancel()
        with pytest.raises(asyncio.CancelledError):
            await waiter
        assert cache._locks["a"][1] == 1
    assert not cache._locks


@pytest.mark.parametrize("ttl", [0, -1])
def test_invalid_ttl(ttl):
    with pytest.raises(ValueError):
        TTLCache(ttl)


async def test_none_is_a_cacheable_generic_value():
    cache = TTLCache(1)
    calls = 0

    async def loader():
        nonlocal calls
        calls += 1
        return None

    assert await cache.get_or_load("none", loader) == (None, False)
    assert await cache.get_or_load("none", loader) == (None, True)
    assert calls == 1
