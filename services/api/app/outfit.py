"""오늘 옷차림 안내 (F-013, DECISIONS D-080). 아침 알림의 문장을 만든다.

화면(apps/web/src/onjip/outfit.ts 의 outfitAdvice, OutfitCard.tsx 의 outfitLine)과 같은 규칙이다.
알림과 화면의 문장이 어긋나지 않게, 두 쪽이 같은 사례 파일로 시험한다
(apps/web/src/onjip/fixtures/outfit-lines.json).
한쪽 규칙이나 문구를 바꾸면 다른 쪽과 사례 파일도 함께 바꾼다.

- 기준값은 `config/outfit_v1.yaml` 에만 둔다. 옷 단계 기준은 공식 기준이 없는 임시 가정값이다.
- 값이 없으면 지어내지 않는다. 기온이 확인된 예보 시각이 모자라면 None 을 돌려준다.
- 4단계 판단과 무관하다. 기상청 특보를 전하는 표현을 쓰지 않는다.
"""

import math
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, ConfigDict, Field, model_validator

KST = ZoneInfo("Asia/Seoul")

COLD_LEVELS = ("heavy", "coat", "jacket", "light")


class Wind(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slightly_strong_ms: float = Field(gt=0)
    strong_ms: float = Field(gt=0)


class WindChill(BaseModel):
    model_config = ConfigDict(extra="forbid")

    max_temp_c: float
    min_wind_ms: float = Field(gt=0)


class Levels(BaseModel):
    model_config = ConfigDict(extra="forbid")

    heavy_below_c: float
    coat_below_c: float
    jacket_below_c: float
    light_below_c: float
    hot_from_c: float
    very_hot_from_c: float

    @model_validator(mode="after")
    def _ascending(self):
        steps = [
            self.heavy_below_c,
            self.coat_below_c,
            self.jacket_below_c,
            self.light_below_c,
            self.hot_from_c,
            self.very_hot_from_c,
        ]
        if steps != sorted(steps):
            raise ValueError("levels: 낮은 단계부터 오름차순이어야 한다")
        return self


class Swing(BaseModel):
    model_config = ConfigDict(extra="forbid")

    min_gap_c: float = Field(gt=0)
    day_from_hour: int = Field(ge=0, le=23)
    day_until_hour: int = Field(ge=0, le=23)
    morning_before_hour: int = Field(ge=0, le=23)
    evening_from_hour: int = Field(ge=0, le=23)


class Daytime(BaseModel):
    """'맑음'·'습도 높음'을 보는 낮 시간대(한국 시간)와 판정 기준."""

    model_config = ConfigDict(extra="forbid")

    from_hour: int = Field(ge=0, le=23)
    until_hour: int = Field(ge=0, le=23)
    min_hours: int = Field(gt=0)  # 값이 확인된 낮 예보 시각이 이보다 적으면 판정하지 않는다
    min_share: float = Field(gt=0, le=1)  # 낮 예보 시각 중 이 비율 이상이 해당해야 한다
    clear_sky: list[int]  # 맑음으로 보는 하늘 상태(SKY) 코드
    humid_from_pct: float = Field(gt=0, le=100)


class OutfitConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outfit_version: str = Field(min_length=1)
    rain_pty: list[int]
    snow_pty: list[int]
    wind: Wind
    wind_chill: WindChill
    levels: Levels
    swing: Swing
    daytime: Daytime
    min_hours: int = Field(gt=0)


def load_outfit_config(path: Path) -> OutfitConfig:
    return OutfitConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


@dataclass(frozen=True)
class Point:
    """한 시각의 바깥 값. at 이 None 이면 '지금'(실황)이다."""

    temp_c: float
    wind_ms: float | None = None
    at: datetime | None = None


@dataclass(frozen=True)
class Advice:
    level: str  # heavy | coat | jacket | light | none | hot | veryHot
    rain: bool
    snow: bool
    wind: str | None  # weak | slightly | strong
    low_feel: float  # 가장 낮은 체감 온도
    low_temp: float  # 그 시각의 기온
    low_at: datetime | None  # None = 지금
    high: float
    high_at: datetime | None
    wind_chill: bool  # 가장 낮은 체감이 바람을 반영한 값인가
    sunny: bool = False  # 낮 예보의 절반 이상이 맑음(비·눈 없음)
    humid: bool = False  # 낮 예보의 절반 이상이 습도 기준 이상(비·눈 없음)


def feel_temp(temp_c: float, wind_ms: float | None, config: OutfitConfig) -> tuple[float, bool]:
    """겨울철 체감온도(기상청 계산식). (체감, 바람을 반영했는가). 조건 밖이면 기온 그대로다.

    13.12 + 0.6215·Ta − 11.37·V^0.16 + 0.3965·V^0.16·Ta  (Ta: 기온 ℃, V: 풍속 km/h)
    """
    chill = config.wind_chill
    if wind_ms is None or temp_c > chill.max_temp_c or wind_ms < chill.min_wind_ms:
        return temp_c, False
    v = (wind_ms * 3.6) ** 0.16
    return 13.12 + 0.6215 * temp_c - 11.37 * v + 0.3965 * v * temp_c, True


def wind_level(wind_ms: float | None, config: OutfitConfig) -> str | None:
    if wind_ms is None:
        return None
    if wind_ms >= config.wind.strong_ms:
        return "strong"
    return "slightly" if wind_ms >= config.wind.slightly_strong_ms else "weak"


def level_of(low_feel: float, high: float | None, config: OutfitConfig) -> str:
    a = config.levels
    if low_feel < a.heavy_below_c:
        return "heavy"
    if low_feel < a.coat_below_c:
        return "coat"
    if low_feel < a.jacket_below_c:
        return "jacket"
    if low_feel < a.light_below_c:
        return "light"
    if high is not None and high >= a.very_hot_from_c:
        return "veryHot"
    if high is not None and high >= a.hot_from_c:
        return "hot"
    return "none"


def advise(
    *,
    now_temp_c: float | None,
    now_wind_ms: float | None,
    now_pty: float | None,
    hours,
    config: OutfitConfig,
) -> Advice | None:
    """지금 값(있으면)과 예보 시각들로 오늘 옷차림을 정한다.

    hours 는 valid_at·temp_c·wind_ms·pty 를 가진 예보 시각 목록이다(domain.env.ForecastHour).
    기온이 확인된 예보 시각이 min_hours 보다 적으면 None 이다.
    예보에 풍속이 없는 시각은 지금 풍속으로 본다(화면과 같다). 그것도 없으면 바람을 반영하지 않는다.
    """
    usable = sorted((h for h in hours if h.temp_c is not None), key=lambda h: h.valid_at)
    if len(usable) < config.min_hours:
        return None
    points = [] if now_temp_c is None else [Point(now_temp_c, now_wind_ms, None)]
    points += [
        Point(h.temp_c, h.wind_ms if h.wind_ms is not None else now_wind_ms, h.valid_at)
        for h in usable
    ]
    low, low_feel, chill = points[0], math.inf, False
    for point in points:
        value, used_wind = feel_temp(point.temp_c, point.wind_ms, config)
        if value < low_feel:  # 같으면 이른 시각
            low, low_feel, chill = point, value, used_wind
    high = points[0]
    for point in points:
        if point.temp_c > high.temp_c:
            high = point
    winds = [p.wind_ms for p in points if p.wind_ms is not None]
    ptys = [int(p) for p in [now_pty, *(h.pty for h in usable)] if p is not None]
    rain = any(p in config.rain_pty for p in ptys)
    snow = any(p in config.snow_pty for p in ptys)
    day = config.daytime
    daytime = [
        h for h in usable if day.from_hour <= h.valid_at.astimezone(KST).hour <= day.until_hour
    ]

    def mostly(values, hit) -> bool:
        """낮 예보 중 값이 확인된 시각이 충분하고, 그중 기준 비율 이상이 해당하는가."""
        known = [v for v in values if v is not None]
        if len(known) < day.min_hours:
            return False  # 확인된 값이 모자라면 맑다·습하다고 하지 않는다
        return sum(1 for v in known if hit(v)) >= day.min_share * len(known)

    dry = not rain and not snow
    return Advice(
        level=level_of(low_feel, high.temp_c, config),
        rain=rain,
        snow=snow,
        sunny=dry and mostly([h.sky for h in daytime], lambda v: int(v) in day.clear_sky),
        humid=dry and mostly([h.humidity_pct for h in daytime], lambda v: v >= day.humid_from_pct),
        wind=wind_level(max(winds), config) if winds else None,
        low_feel=low_feel,
        low_temp=low.temp_c,
        low_at=low.at,
        high=high.temp_c,
        high_at=high.at,
        wind_chill=chill,
    )


def _js_round(value: float) -> int:
    """화면(JavaScript Math.round)과 같은 반올림: .5 는 위로."""
    return math.floor(value + 0.5)


def degrees(value: float) -> str:
    """화면의 degrees() 와 같은 표기: 소수 첫째 자리까지, 정수면 소수 없이. 예: "13°", "-4.5°"."""
    tenths = _js_round(value * 10)
    return f"{tenths // 10}°" if tenths % 10 == 0 else f"{tenths / 10:.1f}°"


ACT = {
    "heavy": "패딩을 입으세요.",
    "coat": "두툼한 겉옷을 입으세요.",
    "jacket": "겉옷을 챙기세요.",
    "light": "얇은 겉옷 하나 챙기세요.",
}


def line(advice: Advice, config: OutfitConfig) -> str:
    """오늘 옷차림 한 문장(이유 + 할 일). 화면의 outfitLine 과 같은 순서·같은 문구다.

    문구는 docs/spec/F-013_옷차림_알림.md 4.1절(2026-12-05 확정)이다.
    우선순위: 비 > 눈 > 추운 쪽(강풍·약간 강한 바람·체감·일교차·단계별) > 매우 더움 > 맑고 더움
    > 습도 높음 > 더움 > 가벼운 날.
    화면은 이유와 할 일 사이에서 줄을 바꾸고, 알림은 한 칸 띄운다.
    """
    if advice.rain:
        return "오늘은 비 소식이 있어요. 우산을 챙기고 길을 조심하세요."
    if advice.snow:
        return "오늘은 눈 소식이 있어요. 미끄러운 길을 조심하세요."
    level = advice.level
    if level in COLD_LEVELS:
        act = ACT[level]
        if advice.wind == "strong" and (advice.wind_chill or level != "light"):
            return f"오늘은 바람이 강하게 불어요. 체감 온도가 많이 낮을 수 있으니 {act}"
        if advice.wind == "slightly" and level in ("jacket", "light"):
            return f"오늘은 바람이 제법 불어요. 체감 온도가 낮을 수 있으니 {act}"
        if advice.wind_chill and level in ("heavy", "coat"):
            return f"찬 바람 때문에 체감이 {degrees(_js_round(advice.low_feel))}예요. {act}"
        swing = config.swing
        if (
            advice.high - advice.low_temp >= swing.min_gap_c
            and advice.high_at is not None
            and swing.day_from_hour <= advice.high_at.astimezone(KST).hour <= swing.day_until_hour
            and level in ("jacket", "light", "coat")
        ):
            if advice.low_at is None:
                # 가장 쌀쌀한 때가 '지금'이면 아침·저녁이라고 단정하지 않는다(화면과 같다).
                return f"일교차가 커요. {act}"
            low_hour = advice.low_at.astimezone(KST).hour
            when = (
                "아침"
                if low_hour < swing.morning_before_hour
                else "저녁"
                if low_hour >= swing.evening_from_hour
                else None
            )
            if when:
                return f"{when}엔 쌀쌀하고 낮엔 따뜻해요. {act}"
        if level == "heavy":
            return "오늘은 많이 추워요. 패딩과 목도리로 체온을 지켜 주세요."
        if level == "coat":
            return "오늘은 많이 쌀쌀해요. 따뜻한 겉옷으로 체온을 지켜 주세요."
        if level == "light":
            return "조금 선선해요. 얇은 겉옷 하나 챙기세요."
        return f"가장 쌀쌀할 때 {degrees(advice.low_temp)}예요. {act}"
    if level == "veryHot":
        return f"오늘은 낮에 {degrees(advice.high)}까지 올라요. 가볍게 입고 물을 충분히 챙기세요."
    if level == "hot" and advice.sunny:
        return "오늘은 맑고 햇볕이 따가울 수 있어요. 모자나 양산을 챙기세요."
    if advice.humid:
        return "오늘은 습도가 높아요. 통풍이 잘되는 옷을 입고 수분도 충분히 챙기세요."
    if level == "hot":
        return f"오늘은 낮에 {degrees(advice.high)}까지 올라요. 통풍이 잘되는 가벼운 옷을 입으세요."
    return "가볍게 입어도 되는 날씨예요."
