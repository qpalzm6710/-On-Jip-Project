"""회원 계정: 아이디 규칙과 비밀번호 해시 (D-050).

비밀번호는 표준 라이브러리의 scrypt로 해시해 저장한다(새 의존성 없음). 원문은 저장·기록하지 않는다.
저장 형식: ``scrypt$n$r$p$salt(hex)$hash(hex)`` — 나중에 비용을 올려도 옛 해시를 검증할 수 있다.
"""

import hashlib
import hmac
import re
import secrets

# D-069: OWASP Password Storage Cheat Sheet 의 scrypt 최소 구성 가운데 하나(N=2^14, r=8, p=5).
# 기본 권고(N=2^17, p=1)는 해시 한 번에 메모리 128MiB 가 들어 작은 서버에서 동시 로그인이 부담된다.
# 같은 문서가 동등한 대안으로 적은 조합 중 메모리 16MiB 인 것을 쓴다(연산은 p 로 5배).
SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 5
_KEY_LEN = 32
_LOGIN_ID = re.compile(r"[a-z0-9_]{4,20}")

_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
RESET_TTL_MIN = 30  # 재설정 링크가 살아 있는 시간(분)

PASSWORD_MIN = 8
PASSWORD_MAX = 72

# 새 비밀번호 작성 규칙 (D-081). 화면(apps/web/src/onjip/password.ts)과 같은 규칙이다. 화면만 막으면
# API 를 직접 부르는 요청은 막지 못하므로 서버가 같은 규칙으로 다시 확인한다.
# 가입과 비밀번호 다시 정하기에만 쓴다. 로그인에는 쓰지 않는다
# (예전에 정한 비밀번호로도 들어올 수 있어야 한다).
# 쉬운 비밀번호만 막는다:
#   · 8자 이상, 영문·숫자·특수문자 중 2종류 이상
#   · 같은 글자 4번 이상 연속, 5글자 이상 이어진 숫자·영문(12345, abcde), 키보드 5글자 나열(qwert)
#   · 아이디를 그대로 포함, 아주 흔한 비밀번호
# !! 개인정보 안전성 확보조치 기준의 예시(3종류 8자·2종류 10자)보다 단순하다. 팀 확정이 필요하다.
PASSWORD_MIN_KINDS = 2
PASSWORD_REPEAT_RUN = 4
PASSWORD_SEQUENCE_RUN = 5
_KEYBOARD_ROWS = ("qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890")
_COMMON_WORDS = (
    "password",
    "passw0rd",
    "qwerty",
    "iloveyou",
    "admin",
    "welcome",
    "letmein",
    "sion",
    "onjip",
)
_COMMON_FULL = (
    "1q2w3e4r",
    "1qaz2wsx",
    "qwer1234",
    "asdf1234",
    "abcd1234",
    "a1234567",
    "abc12345",
    "zaq12wsx",
)
_REPEAT = re.compile(rf"(.)\1{{{PASSWORD_REPEAT_RUN - 1}}}", re.DOTALL)
_ALNUM = re.compile(r"[a-z0-9]")

# 화면의 안내 문구와 같다(apps/web/src/onjip/connect-copy.ts 의 pwProblems).
PASSWORD_MESSAGES = {
    "kinds": "영문과 숫자를 섞어 주세요.",
    "length": f"{PASSWORD_MIN}자 이상으로 해 주세요.",
    "repeat": "같은 글자를 4번 이상 이어 쓸 수 없어요.",
    "sequence": "12345, abcde처럼 이어진 글자는 쓸 수 없어요.",
    "keyboard": "qwert처럼 키보드 순서대로 쓴 글자는 쓸 수 없어요.",
    "id": "아이디가 들어가면 안 돼요.",
    "common": "너무 흔한 비밀번호예요. 다른 것으로 정해 주세요.",
}


def _has_sequence(lowered: str) -> bool:
    up = down = 1
    for prev, cur in zip(lowered, lowered[1:], strict=False):
        step = ord(cur) - ord(prev)
        same_kind = bool(_ALNUM.fullmatch(cur) and _ALNUM.fullmatch(prev))
        up = up + 1 if same_kind and step == 1 else 1
        down = down + 1 if same_kind and step == -1 else 1
        if up >= PASSWORD_SEQUENCE_RUN or down >= PASSWORD_SEQUENCE_RUN:
            return True
    return False


def _has_keyboard_run(lowered: str) -> bool:
    run = PASSWORD_SEQUENCE_RUN
    for row in _KEYBOARD_ROWS:
        for line in (row, row[::-1]):
            if any(line[i : i + run] in lowered for i in range(len(line) - run + 1)):
                return True
    return False


def password_problems(password: str, login_id: str = "") -> list[str]:
    """새 비밀번호가 어긴 규칙들(화면의 checkPassword 와 같은 순서). 없으면 빈 목록."""
    lowered = password.lower()
    kinds = sum(
        1 for pattern in (r"[A-Za-z]", r"[0-9]", r"[^A-Za-z0-9\s]") if re.search(pattern, password)
    )
    problems = []
    if kinds < PASSWORD_MIN_KINDS:
        problems.append("kinds")
    if len(password) < PASSWORD_MIN:
        problems.append("length")
    if _REPEAT.search(password):
        problems.append("repeat")
    if _has_sequence(lowered):
        problems.append("sequence")
    if _has_keyboard_run(lowered):
        problems.append("keyboard")
    owner = login_id.strip().lower()
    if len(owner) >= 4 and owner in lowered:
        problems.append("id")
    letters = re.sub(r"[^a-z]", "", lowered)
    if lowered in _COMMON_FULL or letters in _COMMON_WORDS:
        problems.append("common")
    return problems


def password_error(password: str, login_id: str = "") -> str | None:
    """새 비밀번호를 받을 수 없는 이유 한 문장. 받아도 되면 None."""
    problems = password_problems(password, login_id)
    return PASSWORD_MESSAGES[problems[0]] if problems else None


def normalize_login_id(raw: str) -> str | None:
    """영문 소문자·숫자·밑줄 4~20자. 대문자는 소문자로 바꾼다. 맞지 않으면 None."""
    value = raw.strip().lower()
    return value if _LOGIN_ID.fullmatch(value) else None


def normalize_email(raw: str) -> str | None:
    """모양만 확인한다(실제로 받는 주소인지는 재설정 메일이 도착하는지로 알 수 있다)."""
    value = raw.strip().lower()
    return value if len(value) <= 254 and _EMAIL.fullmatch(value) else None


def mask_email(email: str) -> str:
    """화면에 보일 때 가린 주소. 예: hy***@example.com"""
    name, _, domain = email.partition("@")
    return f"{name[:2]}***@{domain}"


def new_reset_token() -> str:
    return secrets.token_urlsafe(32)


def reset_token_hash(settings, token: str) -> str:
    key = settings.session_secret.get_secret_value().encode()
    return hmac.new(key, f"{settings.app_mode}:reset:{token}".encode(), hashlib.sha256).hexdigest()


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
