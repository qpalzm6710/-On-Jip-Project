"""회원 계정: 아이디 규칙과 비밀번호 해시 (D-050).

비밀번호는 표준 라이브러리의 scrypt로 해시해 저장한다(새 의존성 없음). 원문은 저장·기록하지 않는다.
저장 형식: ``scrypt$n$r$p$salt(hex)$hash(hex)`` — 나중에 비용을 올려도 옛 해시를 검증할 수 있다.
"""

import hashlib
import hmac
import re
import secrets

SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1
_KEY_LEN = 32
_LOGIN_ID = re.compile(r"[a-z0-9_]{4,20}")

PASSWORD_MIN = 8
PASSWORD_MAX = 72


def normalize_login_id(raw: str) -> str | None:
    """영문 소문자·숫자·밑줄 4~20자. 대문자는 소문자로 바꾼다. 맞지 않으면 None."""
    value = raw.strip().lower()
    return value if _LOGIN_ID.fullmatch(value) else None


def _derive(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, dklen=_KEY_LEN)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _derive(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, digest = stored.split("$")
        if scheme != "scrypt":
            return False
        candidate = _derive(password, bytes.fromhex(salt), int(n), int(r), int(p))
        return hmac.compare_digest(candidate, bytes.fromhex(digest))
    except (ValueError, TypeError):
        return False


# 없는 아이디로 로그인할 때도 같은 시간이 걸리게 하는 해시(아이디 존재 여부를 시간으로 알 수 없게).
DUMMY_HASH = hash_password(secrets.token_urlsafe(16))
