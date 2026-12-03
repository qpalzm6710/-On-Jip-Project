"""D-081 새 비밀번호 작성 규칙. 화면(apps/web/src/onjip/password.test.ts)과 같은 사례다."""

import pytest
from app import accounts


def problems(password, login_id=""):
    return accounts.password_problems(password, login_id)


def ok(password, login_id=""):
    return problems(password, login_id) == []


def test_easy_passwords_do_not_pass():
    assert not ok("ddd")
    assert {"kinds", "repeat"} <= set(problems("dddddddd"))
    assert not ok("11111111")
    assert not ok("abcdefgh")  # 영문만
    assert not ok("")


def test_letters_and_digits_of_eight_characters_pass():
    assert not ok("sion2026")  # 아주 흔한 단어에 숫자만 붙인 것
    assert ok("tg7kqzmp")
    assert ok("Tg7!kqz9")
    assert "length" in problems("tg7kqz")  # 8자 미만
    assert ok("한글비밀1번호요")  # 영문이 아닌 글자는 특수문자 종류로 센다(화면과 같다)


def test_repeats_sequences_and_keyboard_runs():
    assert "repeat" in problems("Tg7dddd9")
    assert ok("Tg7ddd91")  # 3번까지는 괜찮다
    assert "sequence" in problems("Tg712345x")
    assert "sequence" in problems("Tg7abcde1")
    assert "sequence" in problems("Tg7EDCBA1")  # 내림차순, 대문자
    assert ok("Tg7ab1234")  # 4글자 연속은 괜찮다
    assert "keyboard" in problems("Tg7qwerty1")
    assert "keyboard" in problems("Tg7LKJHG1")  # 역방향, 대문자


def test_login_id_and_common_passwords():
    assert "id" in problems("seoyoung7x", "seoyoung")
    assert "id" in problems("SeoYoung7x", " seoyoung ")
    assert "common" in problems("Password1")
    assert "common" in problems("1q2w3e4r")
    assert ok("Tg7kqz9x", "ab")  # 아이디가 4자 미만이면 견주지 않는다


def test_first_problem_becomes_one_sentence():
    assert accounts.password_error("tg7kqzmp") is None
    assert accounts.password_error("abcdefgh") == "영문과 숫자를 섞어 주세요."
    assert accounts.password_error("tg7kqz") == "8자 이상으로 해 주세요."
    assert accounts.password_error("seoyoung7x", "seoyoung") == "아이디가 들어가면 안 돼요."


@pytest.mark.parametrize(
    "key", ["kinds", "length", "repeat", "sequence", "keyboard", "id", "common"]
)
def test_messages_are_the_same_as_the_web_copy(key):
    """화면이 먼저 보여 주는 안내와 서버가 돌려주는 안내가 같은 문장이어야 한다."""
    from pathlib import Path

    copy = Path(__file__).resolve().parents[2] / "apps/web/src/onjip/connect-copy.ts"
    source = copy.read_text(encoding="utf-8")
    message = accounts.PASSWORD_MESSAGES[key]
    if key == "length":
        assert "length: (n: number) => `${n}자 이상으로 해 주세요.`" in source
        assert message == f"{accounts.PASSWORD_MIN}자 이상으로 해 주세요."
    else:
        assert f"{key}: '{message}'" in source
