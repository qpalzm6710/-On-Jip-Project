"""Process-local TTL cache; a cache instance belongs to one asyncio event loop.

get_or_load returns (value, cache_hit). Failed loaders are never cached and expired
values are never returned. The clock is injectable for deterministic expiry tests.
"""

import asyncio
from collections.abc import Awaitable, Callable, Hashable
from contextlib import asynccontextmanager
from time import monotonic


class TTLCache[K: Hashable, V]:
    def __init__(self, ttl_s: float, *, clock: Callable[[], float] = monotonic) -> None:
        if ttl_s <= 0:
            raise ValueError("ttl_s must be positive")
        self.ttl_s = ttl_s
        self._clock = clock
        self._entries: dict[K, tuple[float, V]] = {}
        self._locks: dict[K, tuple[asyncio.Lock, int]] = {}

    def get(self, key: K) -> V | None:
        entry = self._entries.get(key)
        if entry is None:
            return None
        expires, value = entry
        if self._clock() >= expires:
            self._entries.pop(key, None)
            return None
        return value

    def set(self, key: K, value: V) -> None:
        self._entries[key] = (self._clock() + self.ttl_s, value)

    @asynccontextmanager
    async def lock(self, key: K):
        lock, users = self._locks.get(key, (asyncio.Lock(), 0))
        self._locks[key] = (lock, users + 1)
        try:
            async with lock:
                yield
        finally:
            _, users = self._locks[key]
            if users == 1:
                del self._locks[key]
            else:
                self._locks[key] = (lock, users - 1)

    async def get_or_load(self, key: K, loader: Callable[[], Awaitable[V]]) -> tuple[V, bool]:
        async with self.lock(key):
            self.get(key)  # Remove an expired entry, including a cached None.
            if key in self._entries:
                return self._entries[key][1], True
            value = await loader()
            self.set(key, value)
            return value, False
