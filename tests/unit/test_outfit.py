"""F-013 오늘 옷차림: 판단 규칙과 문장. 화면(apps/web)과 같은 기준·같은 문장인지도 본다."""

import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from app import outfit
from app.domain.env import ForecastHour

ROOT = Path(__file__).resolve().parents[2]
CONFIG = outfit.load_outfit_config(ROOT / "config" / "outfit_v1.yaml")
WEB = ROOT / "apps" / "web" / "src" / "onjip"
CASES = json.loads((WEB / "fixtures" / "outfit-lines.json").read_text(encoding="utf-8"))["cases"]
DAY = datetime(2026, 4, 10, tzinfo=UTC)


def kst(hour):
    return None if hour is None else DAY + timedelta(hours=hour - 9)


def hours(*temps, start=7, **values):
    return [
        ForecastHour(valid_at=kst(start + i), temp_c=temp, **{"pty": 0.0, "wind_ms": 1.0, **values})
        for i, temp in enumerate(temps)
    ]


def advise(forecast, *, temp=None, wind=None, pty=None):
    return outfit.advise(
        now_temp_c=temp, now_wind_ms=wind, now_pty=pty, hours=forecast, config=CONFIG
    )


# ---------- 기상청 기준 ----------


def test_wind_chill_follows_the_kma_formula_only_in_cold_wind():
    assert outfit.feel_temp(15, 8, CONFIG) == (15, False)  # 기온이 높으면 기온 그대로
    assert outfit.feel_temp(5, 1, CONFIG) == (5, False)  # 바람이 약하면 기온 그대로
    assert outfit.feel_temp(5, None, CONFIG) == (5, False)  # 바람 값이 없으면 지어내지 않는다
    value, chill = outfit.feel_temp(0, 5, CONFIG)  # 0℃, 5m/s(18km/h)
    assert chill and value == pytest.approx(-4.9, abs=0.05)  # 요청서 9절·화면 시험과 같은 값
    assert outfit.feel_temp(10, 1.3, CONFIG)[1]  # 경계 포함
    assert not outfit.feel_temp(10.1, 5, CONFIG)[1]


def test_wind_level_uses_kma_forecast_terms():
    assert outfit.wind_level(None, CONFIG) is None
    assert [outfit.wind_level(v, CONFIG) for v in (3.9, 4, 8.9, 9)] == [
        "weak",
        "slightly",
        "slightly",
        "strong",
    ]


def test_levels_change_at_the_assumed_boundaries():
    a = CONFIG.levels
    assert outfit.level_of(a.heavy_below_c - 0.1, 10, CONFIG) == "heavy"
    assert outfit.level_of(a.heavy_below_c, 10, CONFIG) == "coat"
    assert outfit.level_of(a.coat_below_c, 20, CONFIG) == "jacket"
    assert outfit.level_of(a.jacket_below_c, 24, CONFIG) == "light"
    assert outfit.level_of(a.light_below_c, 25, CONFIG) == "none"
    assert outfit.level_of(25, a.hot_from_c, CONFIG) == "hot"
    assert outfit.level_of(25, a.very_hot_from_c, CONFIG) == "veryHot"
    assert (
        outfit.level_of(25, None, CONFIG) == "none"
    )  # 최고 기온을 모르면 더운 날로 단정하지 않는다


# ---------- 예보에서 옷차림 정하기 ----------


def test_lowest_feel_and_highest_temperature_come_from_now_and_forecast():
    advice = advise(hours(9, 12, 16, 20, 21, 19), temp=8.0, wind=1.0)
    assert (
        advice.level == "coat" and advice.low_temp == 8.0 and advice.low_at is None
    )  # 지금이 최저
    assert advice.high == 21 and advice.high_at == kst(11)
    assert not advice.rain and not advice.snow and advice.wind == "weak"


def test_wind_chill_decides_the_level_and_missing_forecast_wind_uses_current_wind():
    calm = advise(hours(6, 6, 6))
    assert calm.level == "coat" and not calm.wind_chill
    windy = advise(
        hours(6, 6, 6, wind_ms=None), temp=7.0, wind=6.0
    )  # 예보에 풍속이 없으면 지금 풍속
    assert windy.wind_chill and windy.level == "heavy" and windy.low_feel < 5
    assert windy.low_at == kst(7) and windy.wind == "slightly"


def test_rain_and_snow_follow_pty_codes_and_ignore_unconfirmed_values():
    assert advise(hours(15, 15, 15, pty=1.0)).rain
    assert advise(hours(15, 15, 15, pty=3.0)).snow and not advise(hours(15, 15, 15, pty=3.0)).rain
    mixed = advise(hours(15, 15, 15, pty=2.0))
    assert mixed.rain and mixed.snow
    assert advise(hours(15, 15, 15), pty=4.0).rain  # 지금 소나기
    unknown = advise(hours(15, 15, 15, pty=None))
    assert not unknown.rain and not unknown.snow  # 확인되지 않은 값을 비로 보지 않는다


def test_no_advice_without_enough_forecast_hours():
    assert advise([], temp=20.0) is None  # 지금 기온만으로는 알림 문장을 만들지 않는다
    assert advise(hours(15, 15)) is None
    assert advise(hours(15, 15, None, None)) is None  # 기온이 확인된 시각만 센다
    assert advise(hours(15, 15, 15)) is not None


def test_end_to_end_sentence_from_forecast():
    cold = advise(hours(13, 16, 20, 22, 23, 22, start=7))
    assert outfit.line(cold, CONFIG) == "아침엔 쌀쌀하고 낮엔 따뜻해요. 겉옷을 챙기세요."
    hot = advise(hours(27, 30, 33.5, 34, start=10), temp=26.0)
    assert (
        outfit.line(hot, CONFIG) == "오늘은 낮에 34°까지 올라요. 가볍게 입고 물을 충분히 챙기세요."
    )


# ---------- 맑음·습도 높음 (4.1절 12·13행) ----------


def day(temps, start=11, **values):
    return hours(*temps, start=start, **values)


def test_sunny_needs_half_of_the_daytime_hours_clear_and_no_rain():
    assert advise(day([29, 30, 30, 29], sky=1.0)).sunny
    half = day([29, 30], sky=1.0) + day([30, 29], start=13, sky=4.0)
    assert advise(half).sunny  # 절반이면 맑음
    mostly_cloudy = day([29], sky=1.0) + day([30, 30, 29], start=12, sky=3.0)
    assert not advise(mostly_cloudy).sunny
    assert not advise(day([29, 30, 30, 29], sky=1.0, pty=1.0)).sunny  # 비가 오면 맑다고 하지 않는다
    assert not advise(day([29, 30, 30, 29])).sunny  # 하늘 상태를 모르면 지어내지 않는다
    assert not advise(day([29, 30, 30], start=17, sky=1.0)).sunny  # 낮 시간대 밖
    one = day([29], start=16, sky=1.0) + day([28, 27], start=17, sky=1.0)
    assert not advise(one).sunny  # 확인된 낮 시각이 하나뿐이면 판정하지 않는다


def test_humid_needs_half_of_the_daytime_hours_at_the_ventilation_limit():
    limit = CONFIG.daytime.humid_from_pct
    assert advise(day([26, 27, 27, 26], humidity_pct=limit)).humid  # 경계 포함
    assert not advise(day([26, 27, 27, 26], humidity_pct=limit - 0.1)).humid
    assert not advise(day([26, 27, 27, 26], humidity_pct=90.0, pty=1.0)).humid
    assert not advise(day([26, 27, 27, 26])).humid  # 습도를 모르면 지어내지 않는다


def test_humidity_limit_is_the_ventilation_rule_value():
    import yaml

    rules = yaml.safe_load((ROOT / "config" / "rules_v0.yaml").read_text(encoding="utf-8"))
    assert CONFIG.daytime.humid_from_pct == rules["ventilate_humidity_max_pct"]


def test_sunny_and_humid_sentences_end_to_end():
    sunny = advise(day([29, 30, 30, 29], sky=1.0, humidity_pct=80.0))
    assert (
        outfit.line(sunny, CONFIG) == "오늘은 맑고 햇볕이 따가울 수 있어요. 모자나 양산을 챙기세요."
    )
    humid = advise(day([24, 26, 26, 25], sky=4.0, humidity_pct=80.0))
    assert outfit.line(humid, CONFIG) == (
        "오늘은 습도가 높아요. 통풍이 잘되는 옷을 입고 수분도 충분히 챙기세요."
    )


# ---------- 화면과 같은 문장 ----------


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_sentence_matches_the_cases_shared_with_the_web_app(case):
    a = case["advice"]
    advice = outfit.Advice(
        level=a["level"],
        rain=a["rain"],
        snow=a["snow"],
        wind=a["wind"],
        low_feel=a["lowFeel"],
        low_temp=a["lowTemp"],
        low_at=kst(a["lowAtKstHour"]),
        high=a["high"],
        high_at=kst(a["highAtKstHour"]),
        wind_chill=a["windChill"],
        sunny=a["sunny"],
        humid=a["humid"],
    )
    assert outfit.line(advice, CONFIG) == case["text"]


def test_degrees_matches_the_web_format():
    assert [outfit.degrees(v) for v in (13, 13.44, 13.45, -1.5, -0.04, 0.05, -4.96)] == [
        "13°",
        "13.4°",
        "13.5°",
        "-1.5°",
        "0°",
        "0.1°",
        "-5°",
    ]


def _ts_numbers(source, name):
    body = re.search(rf"{name}\s*=\s*(?:new Set\()?[\[{{]([^\]}}]*)[\]}}]", source).group(1)
    pairs = re.findall(r"(\w+):\s*(-?[\d.]+)", body)
    return {k: float(v) for k, v in pairs} if pairs else [int(v) for v in re.findall(r"\d+", body)]


def test_thresholds_are_the_same_numbers_as_the_web_app():
    """화면은 같은 기준을 코드에 갖고 있다. 한쪽만 바꾸면 알림과 화면이 어긋나므로 여기서 잡는다."""
    source = (WEB / "outfit.ts").read_text(encoding="utf-8")
    a = CONFIG.levels
    assert _ts_numbers(source, "OUTFIT_ASSUMED") == {
        "heavy": a.heavy_below_c,
        "coat": a.coat_below_c,
        "jacket": a.jacket_below_c,
        "light": a.light_below_c,
        "hot": a.hot_from_c,
        "veryHot": a.very_hot_from_c,
    }
    assert _ts_numbers(source, "WIND_KMA") == {
        "slightlyStrong": CONFIG.wind.slightly_strong_ms,
        "strong": CONFIG.wind.strong_ms,
    }
    assert _ts_numbers(source, "RAIN_PTY") == CONFIG.rain_pty
    assert _ts_numbers(source, "SNOW_PTY") == CONFIG.snow_pty
    day = CONFIG.daytime
    assert float(re.search(r"HUMID_PCT = (\d+)", source).group(1)) == day.humid_from_pct
    assert [int(re.search(r"SKY_CLEAR = (\d+)", source).group(1))] == day.clear_sky
    window = (
        f"kstHourOf(h.valid_at) >= {day.from_hour} && kstHourOf(h.valid_at) <= {day.until_hour}"
    )
    assert source.count(window) == 2  # 맑음·습도 두 곳
    assert f"daytime.length >= {day.min_hours}" in source
    assert f"damp.length >= {day.min_hours}" in source


def test_config_rejects_unordered_levels():
    raw = CONFIG.model_dump()
    raw["levels"]["coat_below_c"] = 3.0
    with pytest.raises(ValueError):
        outfit.OutfitConfig.model_validate(raw)
