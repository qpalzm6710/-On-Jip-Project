"""Participation codes: issue, look up, and throttle wrong guesses.

A code is 6 characters from an alphabet without look-alikes (0/O, 1/I/L). Only an HMAC keyed
with SESSION_SECRET is stored, so a leaked database does not reveal working codes.
"""

import hashlib
import hmac
import re
import secrets
from datetime import UTC, timedelta
from uuid import uuid4

from sqlalchemy import delete, select

from app.db.models import LoginFailure, ParticipationCode

ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 6
_SEPARATORS = re.compile(r"[\s\-]")


def utc(value):
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def normalize(raw: str) -> str:
    return _SEPARATORS.sub("", raw).upper()


def code_hash(settings, code: str) -> str:
    key = settings.session_secret.get_secret_value().encode()
    message = f"{settings.app_mode}:{code}".encode()
    return hmac.new(key, message, hashlib.sha256).hexdigest()


def issue(db, settings, now, household_id=None):
    """Create a code row; returns (row, code). The code itself is never stored."""
    while True:
        code = "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH))
        digest = code_hash(settings, code)
        if db.scalar(select(ParticipationCode.id).where(ParticipationCode.code_hash == digest)):
            continue
        row = ParticipationCode(
            id=str(uuid4()),
            mode=settings.app_mode,
            code_hash=digest,
            household_id=household_id,
            created_at=now,
        )
        db.add(row)
        db.flush()
        return row, code


def find(db, settings, raw: str):
    code = normalize(raw)
    if len(code) != CODE_LENGTH:
        return None
    return db.scalar(
        select(ParticipationCode).where(
            ParticipationCode.code_hash == code_hash(settings, code),
            ParticipationCode.mode == settings.app_mode,
            ParticipationCode.revoked_at.is_(None),
        )
    )


class LoginLimiter:
    """Wrong codes, stored in the DB. `limit` wrong codes within `lock_s` lock a key for `lock_s`
    after the last one. Two keys per attempt: the device (signed cookie, tight limit) and the
    client IP (loose limit, so a shared IP does not lock out the neighbours, while clearing
    cookies does not give unlimited guesses). A correct code clears only the device key.
    Concurrent wrong guesses can each pass the check before any is recorded, so a burst may get
    a few extra tries; with 31^6 codes that does not matter."""

    def __init__(self, settings):
        self.settings = settings
        self.window = timedelta(seconds=settings.login_lock_s)

    def _hash(self, kind, value):
        key = self.settings.session_secret.get_secret_value().encode()
        message = f"{self.settings.app_mode}:{kind}:{value}".encode()
        return hmac.new(key, message, hashlib.sha256).hexdigest()

    def keys(self, device, ip):
        """[(key_hash, limit)] for this attempt."""
        s = self.settings
        return [
            (self._hash("device", device), s.login_max_failures),
            (self._hash("ip", ip), s.login_ip_max_failures),
        ]

    def locked(self, db, keys, now) -> bool:
        for key, limit in keys:
            recent = db.scalars(
                select(LoginFailure.failed_at)
                .where(LoginFailure.key_hash == key)
                .order_by(LoginFailure.failed_at.desc())
                .limit(limit)
            ).all()
            if len(recent) < limit:
                continue
            newest, oldest = utc(recent[0]), utc(recent[-1])
            if newest - oldest < self.window and now < newest + self.window:
                return True
        return False

    def fail(self, db, keys, now) -> None:
        # rows older than two windows can no longer be part of an active lock
        db.execute(delete(LoginFailure).where(LoginFailure.failed_at < now - 2 * self.window))
        for key, _ in keys:
            db.add(
                LoginFailure(
                    id=str(uuid4()), mode=self.settings.app_mode, key_hash=key, failed_at=now
                )
            )
        db.commit()

    def reset(self, db, keys) -> None:
        device_key = keys[0][0]
        db.execute(delete(LoginFailure).where(LoginFailure.key_hash == device_key))


def client_ip(request, hops: int) -> str:
    """Socket peer, or with `hops` trusted proxies the X-Forwarded-For entry they added."""
    peer = request.client.host if request.client else "unknown"
    if hops <= 0:
        return peer
    chain = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",")]
    chain = [part for part in chain if part]
    return chain[-hops] if len(chain) >= hops else peer
