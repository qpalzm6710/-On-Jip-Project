"""Shared DB provider cache and leases; legacy TTLCache retained for other consumers."""

import asyncio
from collections.abc import Awaitable, Callable, Hashable
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import asdict
from datetime import UTC, datetime, timedelta, timezone
from time import monotonic
from uuid import uuid4

from sqlalchemy import create_engine, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.db.models import ProviderCache, ProviderCallLog
from app.db.recorder import DatabaseCallRecorder


class CacheBusy(TimeoutError):
    """Another instance is loading; callers return missing within their deadline."""


class DailyLimitExceeded(Exception):
    pass


class DatabaseCache:
    """Portable committed leases, without holding a transaction over network I/O.

    A dead process leaves a lease for at most 30s. Owner-checked writes prevent
    an expired loader overwriting its successor. All timestamps are UTC.
    """

    def __init__(self, sessions, provider, mode, model, ttl_s=3600):
        self._engine = None
        if sessions is None:
            # Backwards-compatible standalone adapter use. App wiring ALWAYS injects
            # its shared database; this isolated DB is only owned by this adapter.
            self._engine = create_engine("sqlite://")
            ProviderCache.__table__.create(self._engine)
            ProviderCallLog.__table__.create(self._engine)
            sessions = sessionmaker(self._engine)
        self.sessions = sessions
        self.provider, self.mode, self.model = provider, mode, model
        self.ttl_s = ttl_s
        self._clock = lambda: datetime.now(UTC)
        self._reservation = ContextVar(f"{provider}_reservation", default=None)

    def _key(self, key):
        return f"{self.provider}:{self.mode}:{key}"

    def get(self, key):
        with self.sessions() as db:
            row = db.get(ProviderCache, self._key(key))
            if row is None or row.payload is None or row.expires_at is None:
                return None
            expires_at = row.expires_at
            if expires_at.tzinfo is None:  # SQLite strips offsets; stored values are UTC.
                expires_at = expires_at.replace(tzinfo=UTC)
            if expires_at <= self._clock():
                return None
            return self.model.model_validate(row.payload)

    def _stamps(self, value):
        """(observed_at, fetched_at) for the cache row.

        Weather/air results carry a dict of EnvValue; region context (D-025) carries its own
        fetched_at and no observations. Models with neither fall back to now.
        """
        values = list(value.values.values()) if hasattr(value, "values") else []
        if values:
            observed = [v.observed_at for v in values if v.observed_at is not None]
            return (min(observed) if observed else None), min(v.fetched_at for v in values)
        return getattr(value, "observed_at", None), getattr(value, "fetched_at", None) or (
            self._clock()
        )

    def set(self, key, value, owner):
        observed_at, fetched_at = self._stamps(value)
        with self.sessions() as db:
            db.execute(
                update(ProviderCache)
                .where(ProviderCache.key == self._key(key), ProviderCache.lock_owner == owner)
                .values(
                    payload=value.model_dump(mode="json"),
                    observed_at=observed_at,
                    fetched_at=fetched_at,
                    expires_at=self._clock() + timedelta(seconds=self.ttl_s),
                )
            )
            db.commit()

    @asynccontextmanager
    async def lock(self, key, *, wait_s=2.0):
        key = self._key(key)
        owner = uuid4().hex
        deadline = monotonic() + wait_s
        while True:
            now = datetime.now(UTC)
            until = now + timedelta(seconds=30)
            with self.sessions() as db:
                acquired = db.execute(
                    update(ProviderCache)
                    .where(
                        ProviderCache.key == key,
                        or_(
                            ProviderCache.lock_expires_at.is_(None),
                            ProviderCache.lock_expires_at <= now,
                        ),
                    )
                    .values(lock_owner=owner, lock_expires_at=until)
                ).rowcount
                db.commit()
                if not acquired:
                    try:
                        db.add(
                            ProviderCache(
                                key=key,
                                provider=self.provider,
                                mode=self.mode,
                                lock_owner=owner,
                                lock_expires_at=until,
                            )
                        )
                        db.commit()
                        acquired = True
                    except IntegrityError:
                        db.rollback()
            if acquired:
                break
            if monotonic() >= deadline:
                raise CacheBusy("provider cache is loading")
            await asyncio.sleep(0.025)
        try:
            yield owner
        finally:
            with self.sessions() as db:
                db.execute(
                    update(ProviderCache)
                    .where(ProviderCache.key == key, ProviderCache.lock_owner == owner)
                    .values(lock_owner=None, lock_expires_at=None)
                )
                db.commit()

    async def get_or_load(self, key, loader):
        cached = self.get(key)
        if cached is not None:
            return cached, True
        async with self.lock(key) as owner:
            cached = self.get(key)
            if cached is not None:
                return cached, True
            value = await loader()
            if value.error is None and any(v.value is not None for v in value.values.values()):
                self.set(key, value, owner)
            return value, False

    @asynccontextmanager
    async def call_slot(self, limit):
        # Reserve BEFORE HTTP so killed/cancelled requests also consume quota.
        # The short lease serializes count + reservation across all station keys.
        if limit is None or self.mode != "live":
            yield
            return
        async with self.lock("quota", wait_s=2):
            now = datetime.now(UTC)
            start = (
                now.astimezone(timezone(timedelta(hours=9)))
                .replace(hour=0, minute=0, second=0, microsecond=0)
                .astimezone(UTC)
            )
            with self.sessions() as db:
                count = db.scalar(
                    select(func.count())
                    .select_from(ProviderCallLog)
                    .where(
                        ProviderCallLog.provider == self.provider,
                        ProviderCallLog.mode == self.mode,
                        ProviderCallLog.called_at >= start,
                        ProviderCallLog.called_at < start + timedelta(days=1),
                    )
                )
                if count >= limit:
                    raise DailyLimitExceeded
                row = ProviderCallLog(
                    provider=self.provider,
                    mode=self.mode,
                    operation="reserved",
                    called_at=now,
                    success=False,
                    error_type="upstream_unavailable",
                )
                db.add(row)
                db.flush()
                reservation = row.id
                db.commit()
        token = self._reservation.set(reservation)
        try:
            yield
        finally:
            self._reservation.reset(token)

    def record(self, record, recorder):
        data = asdict(record)
        # App recorder sanitizes any untrusted strings before storage.
        if isinstance(recorder, DatabaseCallRecorder):
            data = recorder.sanitize(data)
        with self.sessions() as db:
            reservation = self._reservation.get()
            if reservation is None:
                db.add(ProviderCallLog(**data))
            else:
                db.execute(
                    update(ProviderCallLog).where(ProviderCallLog.id == reservation).values(**data)
                )
            db.commit()
        if not isinstance(recorder, DatabaseCallRecorder):
            recorder(record)

    def close(self):
        if self._engine is not None:
            self._engine.dispose()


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
