"""생활 카드: 빨래 · 밤 · 제습 · 결로 (DECISIONS D-033).

4단계 폭염 판단(rules/engine.py)과 따로 돈다. 권고를 바꾸지 않고 그 옆에 붙는 참고 안내다.

원칙:
  - 기준값은 `config/living_v1.yaml` 에만 둔다. 전부 확정본에 없는 가정값이다.
  - 확인된 자료로만 말한다. 예보·실내 습도·대기질이 없으면 그 카드는 내지 않는다
    (없는 자료를 '괜찮음'으로 치지 않는다, AGENTS.md 3).
  - 집 안이 [3단계] 주의 임계선 이상이거나 [4단계] 안전 안내 중이면 하나도 내지 않는다.
    위험할 때는 빨래·절약 이야기를 하지 않는다.
  - 난방을 권하지 않는다(AGENTS.md 7). 결로 카드는 짧은 환기와 가구 배치만 말한다.
"""

from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, ConfigDict, Field

from app.domain.enums import (
    ActionCode,
    EnvKey,
    LivingCardCode,
    LivingCardKind,
    Mode,
    Quality,
    ReasonCode,
    YesNoUnknown,
)
from app.psychro import dew_point_c

KST = ZoneInfo("Asia/Seoul")
# 이 사유가 붙은 권고가 나가는 동안에는 생활 카드를 내지 않는다.
SAFETY_REASONS = frozenset(
    {ReasonCode.HEAT_RISK_GUARDRAIL, ReasonCode.DEMO_HEAT_ALERT, ReasonCode.DEMO_COLD_ALERT}
)
Hour = Field(ge=0, le=24)


class _Section(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    enabled: bool


class LaundryConfig(_Section):
    from_hour: int = Hour
    until_hour: int = Hour
    window_h: int = Field(gt=0, le=6)
    min_hours: int = Field(gt=0)
    humid_rh_pct: float = Field(gt=0, le=100)


class NightConfig(_Section):
    from_hour: int = Hour
    until_hour: int = Hour
    window_h: int = Field(gt=0, le=6)
    min_hours: int = Field(gt=0)
    tropical_night_c: float
    setpoint_c: float


class DehumidifyConfig(_Section):
    indoor_rh_pct: float = Field(gt=0, le=100)
    night_from_hour: int = Hour
    night_until_hour: int = Hour
    night_indoor_min_c: float


class CondensationConfig(_Section):
    outdoor_max_c: float
    # D-049: 표면온도 계수를 한 값으로 단정하지 않고 범위로 본다.
    # weak = 창 주변·외벽 모서리(단열이 약한 곳), typical = 보통 외벽.
    surface_factor_weak: float = Field(gt=0, lt=1)
    surface_factor_typical: float = Field(gt=0, lt=1)
    dewpoint_margin_c: float = Field(ge=0)

    def model_post_init(self, _context: object) -> None:
        if self.surface_factor_weak > self.surface_factor_typical:
            raise ValueError("surface_factor_weak 는 surface_factor_typical 보다 클 수 없다")


class LivingConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    living_version: str = Field(min_length=1)
    enabled_modes: list[Mode]
    # D-035: '했어요'로 실천을 기록할 수 있는 카드. 알림성 카드는 넣지 않는다.
    respondable_cards: list[LivingCardCode]
    laundry: LaundryConfig
    night: NightConfig
    dehumidify: DehumidifyConfig
    condensation: CondensationConfig


def load_living_config(path: Path) -> LivingConfig:
    return LivingConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


@dataclass(frozen=True)
class LivingCard:
    code: LivingCardCode
    kind: LivingCardKind
    title: str
    message: str
    basis: tuple[str, ...]  # 무엇을 보고 판단했는지 (화면의 근거 줄)


def kst_date(now: datetime) -> str:
    """한국 날짜 (YYYY-MM-DD). 생활 카드 '했어요'는 카드별로 이 날짜에 한 번만 남는다."""
    return now.astimezone(KST).strftime("%Y-%m-%d")


def _in_hours(hour: int, start: int, end: int) -> bool:
    """[start, end) 시간대. start 가 end 보다 크면 자정을 넘는 구간이다."""
    return start <= hour < end if start <= end else hour >= start or hour < end


def _clock(at: datetime) -> str:
    local = at.astimezone(KST)
    half = "오전" if local.hour < 12 else "오후"
    return f"{half} {local.hour % 12 or 12}시"


def _valid(snapshot, key):
    value = snapshot.values.get(key)
    return value.value if value is not None and value.quality == Quality.VALID else None


def _upcoming(snapshot, now, window_h):
    """지금 이후 window_h 시간 안의 예보 시각. 믿을 수 있는 예보가 아니면 빈 목록."""
    forecast = snapshot.forecast
    if forecast is None or forecast.quality != Quality.VALID:
        return []
    until = now + timedelta(hours=window_h)
    return [h for h in forecast.hours if now < h.valid_at <= until]


def _forecast_basis(snapshot) -> str:
    forecast = snapshot.forecast
    name = "시연 예보" if forecast.source == "demo" else "기상청 초단기예보"
    return f"{name} ({_clock(forecast.issued_at)} 발표)" if forecast.issued_at else name


# 근거 줄의 문구. 시연 자료를 실제 관측·입력처럼 쓰지 않는다.
_BASIS = {
    "AIR": ("에어코리아 미세먼지 등급", "시연 미세먼지 등급"),
    "INDOOR_T": ("직접 입력한 집 안 온도", "집 안 온도"),
    "INDOOR_TH": ("직접 입력한 집 안 온도·습도", "집 안 온도·습도"),
    "OUT_TH": ("기상청 바깥 기온·습도", "시연 바깥 기온·습도"),
    "OUT_T": ("기상청 바깥 기온", "시연 바깥 기온"),
}


def _basis(snapshot, key: str) -> str:
    live, demo = _BASIS[key]
    return demo if snapshot.mode == Mode.DEMO else live


def _air_bad(snapshot, rules):
    """True = 나쁨이 확인됨, False = 괜찮음이 확인됨, None = 확인할 수 없음."""
    grades = [_valid(snapshot, k) for k in (EnvKey.PM10_GRADE, EnvKey.PM25_GRADE)]
    if any(g is not None and g >= rules.air_grade_block_at for g in grades):
        return True
    return None if any(g is None for g in grades) else False


def _laundry(snapshot, rules, config, now):
    c = config.laundry
    hours = _upcoming(snapshot, now, c.window_h)
    if len(hours) < c.min_hours:
        return None
    basis = (_forecast_basis(snapshot),)
    hold_title = "오늘 빨래는 미루는 게 좋아요"
    tail = (
        " 실내에 널면 방이 눅눅해지고 잘 마르지 않아요. 미루기 어렵다면 건조기를 쓰는 편이 나아요."
    )
    rain_now = _valid(snapshot, EnvKey.PTY)
    wet = next((h for h in hours if h.pty is not None and h.pty != 0), None)
    if rain_now is not None and rain_now != 0:
        message = "지금 비나 눈이 내리고 있어요." + tail
        return LivingCard(
            LivingCardCode.LAUNDRY_HOLD, LivingCardKind.LAUNDRY, hold_title, message, basis
        )
    if wet is not None:
        message = f"{_clock(wet.valid_at)}쯤 비나 눈 소식이 있어요." + tail
        return LivingCard(
            LivingCardCode.LAUNDRY_HOLD, LivingCardKind.LAUNDRY, hold_title, message, basis
        )
    if any(h.pty is None or h.humidity_pct is None for h in hours):
        return None  # 비·습도 예보가 비어 있으면 '좋은 날'이라고도 '나쁜 날'이라고도 하지 않는다
    peak = max(h.humidity_pct for h in hours)
    if peak >= c.humid_rh_pct:
        message = f"앞으로 {len(hours)}시간 동안 공기가 눅눅해요(습도 최고 {peak:g}%)." + tail
        return LivingCard(
            LivingCardCode.LAUNDRY_HOLD, LivingCardKind.LAUNDRY, hold_title, message, basis
        )
    air = _air_bad(snapshot, rules)
    if air is None:
        return None
    if air:
        message = (
            "비 소식은 없지만 미세먼지가 나빠요. 창문을 열고 말리기 어려운 날이에요."
            " 미루거나 건조기를 쓰는 편이 나아요."
        )
        return LivingCard(
            LivingCardCode.LAUNDRY_HOLD, LivingCardKind.LAUNDRY, hold_title, message,
            (*basis, _basis(snapshot, "AIR")),
        )  # fmt: skip
    message = (
        f"앞으로 {len(hours)}시간 동안 비 소식이 없고 공기도 눅눅하지 않아요"
        f"(습도 최고 {peak:g}%). 지금 널어 두면 잘 말라요."
    )
    return LivingCard(
        LivingCardCode.LAUNDRY_OK, LivingCardKind.LAUNDRY, "오늘은 빨래 널기 좋은 날이에요",
        message, (*basis, _basis(snapshot, "AIR")),
    )  # fmt: skip


def _night(snapshot, indoor_c, comfort, recommendation, rules, config, now):
    c = config.night
    hours = _upcoming(snapshot, now, c.window_h)
    if len(hours) < c.min_hours or any(h.temp_c is None for h in hours):
        return None
    basis = (_forecast_basis(snapshot),)
    coolest = min(hours, key=lambda h: h.temp_c)
    if coolest.temp_c >= c.tropical_night_c:
        lead = (
            f"앞으로 {len(hours)}시간 동안 바깥 기온이 {coolest.temp_c:g}℃ 아래로 내려가지 않아요."
            " 창문을 열어도 방이 식기 어려운 밤이에요."
        )
        if comfort is not None and comfort.has_cooling == YesNoUnknown.YES:
            return LivingCard(
                LivingCardCode.NIGHT_SETPOINT,
                LivingCardKind.NIGHT,
                "오늘 밤은 바깥이 식지 않아요",
                lead + f" 에어컨을 껐다 켰다 하기보다 {c.setpoint_c:g}℃ 안팎으로 맞춰 약하게"
                " 계속 켜 두는 편이 덜 더워요. 인버터형 에어컨은 그렇게 쓰는 쪽이 전기를 덜 쓰는"
                " 경우가 많아요.",
                basis,
            )
        return LivingCard(
            LivingCardCode.NIGHT_TROPICAL,
            LivingCardKind.NIGHT,
            "오늘 밤은 바깥이 식지 않아요",
            lead + " 물을 가까이 두고, 너무 더우면 아래에서 '더워요'로 알려 주세요.",
            basis,
        )
    if indoor_c is None or recommendation.action_code == ActionCode.VENTILATE:
        return None
    later = next(
        (h for h in hours if h.temp_c <= indoor_c - rules.ventilate_temp_margin_c and h.pty == 0),
        None,
    )
    if later is None:
        return None
    return LivingCard(
        LivingCardCode.NIGHT_VENT_LATER,
        LivingCardKind.NIGHT,
        f"{_clock(later.valid_at)}쯤 바깥이 더 시원해져요",
        f"예보로는 {_clock(later.valid_at)}쯤 바깥이 {later.temp_c:g}℃까지 내려가요"
        f"(집 안 {indoor_c:g}℃). 그때 창문을 열면 요금 없이 식힐 수 있어요."
        " 미세먼지와 습도는 그때 다시 확인해 드려요.",
        (*basis, _basis(snapshot, "INDOOR_T")),
    )


def _dehumidify(snapshot, indoor_c, indoor_rh, rules, config, hour):
    c = config.dehumidify
    if indoor_c is None or indoor_rh is None or indoor_rh < c.indoor_rh_pct:
        return None
    basis = (_basis(snapshot, "INDOOR_TH"),)
    if _in_hours(hour, c.night_from_hour, c.night_until_hour) and indoor_c >= c.night_indoor_min_c:
        return LivingCard(
            LivingCardCode.DEHUMIDIFIER_NOT_AT_NIGHT,
            LivingCardKind.DEHUMIDIFY,
            "잘 때는 제습기보다 에어컨 제습이 나아요",
            f"집 안 습도가 {indoor_rh:g}%예요. 제습기는 돌아가는 동안 방을 덥혀요."
            " 잠들기 전이라면 에어컨의 제습이나 냉방으로 낮추는 편이 덜 더워요.",
            basis,
        )
    out_c, out_rh = _valid(snapshot, EnvKey.TEMP_C), _valid(snapshot, EnvKey.HUMIDITY_PCT)
    if out_c is None or out_rh is None or out_rh <= 0:
        return None  # 바깥 공기가 더 눅눅한지 확인할 수 없다
    if (
        dew_point_c(out_c, out_rh)
        <= dew_point_c(indoor_c, indoor_rh) - rules.ventilate_dewpoint_margin_c
    ):
        return None  # 바깥 공기가 더 건조하다. 환기로 뺄 수 있으므로 제습을 권하지 않는다
    return LivingCard(
        LivingCardCode.DEHUMIDIFY,
        LivingCardKind.DEHUMIDIFY,
        "지금은 환기보다 제습이에요",
        f"집 안 습도가 {indoor_rh:g}%인데 바깥 공기도 눅눅해서, 창문을 열어도 습기가 빠지지"
        " 않아요. 제습기나 에어컨 제습 기능이 있다면 지금 쓰기 좋아요.",
        (*basis, _basis(snapshot, "OUT_TH")),
    )


def _condensation(snapshot, indoor_c, indoor_rh, rules, config):
    c = config.condensation
    out_c = _valid(snapshot, EnvKey.TEMP_C)
    if indoor_c is None or indoor_rh is None or out_c is None:
        return None
    if out_c > c.outdoor_max_c or out_c >= indoor_c:
        return None
    weak = out_c + c.surface_factor_weak * (indoor_c - out_c)
    typical = out_c + c.surface_factor_typical * (indoor_c - out_c)
    dew = dew_point_c(indoor_c, indoor_rh)
    if dew < weak - c.dewpoint_margin_c:
        return None
    # D-049: 보통 외벽까지 맺힐 정도면 '쉬워요', 창 주변·모서리만이면 '그곳부터'로 나눠 말한다.
    widespread = dew >= typical - c.dewpoint_margin_c
    title = (
        "벽과 창에 물이 맺히기 쉬워요" if widespread else "창 주변과 모서리에 물이 맺힐 수 있어요"
    )
    lead = (
        f"집 안 공기에 수증기가 많아요(이슬점 {dew:.1f}℃). "
        + (
            f"외벽과 창 안쪽(추정 {weak:.0f}~{typical:.0f}℃)에 물이 맺히기 쉬워요."
            if widespread
            else f"단열이 약한 창 주변·외벽 모서리(추정 {weak:.0f}℃)부터 물이 맺힐 수 있어요."
        )
    )
    air = _air_bad(snapshot, rules)
    raining = _valid(snapshot, EnvKey.PTY) not in (None, 0)
    if air or raining:
        how = " 지금은 창문을 열기 어려우니 욕실·주방 환풍기를 잠깐 돌려 주세요."
    else:
        how = " 창문을 5분만 활짝 열어 습기를 내보내 주세요."
    return LivingCard(
        LivingCardCode.CONDENSATION_VENT,
        LivingCardKind.CONDENSATION,
        title,
        lead + how + " 가구를 외벽에서 조금 떼어 두면 곰팡이가 덜 생겨요.",
        (_basis(snapshot, "INDOOR_TH"), _basis(snapshot, "OUT_T"), "외벽 표면온도는 추정값"),
    )


def evaluate_cards(
    *,
    snapshot,
    indoor,
    indoor_fresh: bool,
    comfort,
    recommendation,
    rules,
    config: LivingConfig,
    now: datetime,
    local_hour: int | None = None,
) -> list[LivingCard]:
    """지금 낼 생활 카드. 순서: 결로 → 빨래 → 밤 → 제습.

    local_hour 는 시간대 판단에 쓰는 한국 시각의 시(時)다. 기본은 now 에서 얻고,
    demo 시나리오만 '몇 시의 장면인지'를 정해 넘길 수 있다.
    """
    if snapshot.mode not in config.enabled_modes:
        return []
    indoor_ok = indoor is not None and indoor_fresh and indoor.mode == snapshot.mode
    indoor_c = indoor.temperature_c if indoor_ok else None
    indoor_rh = indoor.humidity_pct if indoor_ok else None
    # 위험할 때는 생활 안내를 하지 않는다.
    if SAFETY_REASONS & set(recommendation.reason_codes):
        return []
    if indoor_c is not None and indoor_c >= rules.cooling_required_indoor_c:
        return []
    hour = now.astimezone(KST).hour if local_hour is None else local_hour
    cards = []
    if config.condensation.enabled:
        cards.append(_condensation(snapshot, indoor_c, indoor_rh, rules, config))
    if config.laundry.enabled and _in_hours(
        hour, config.laundry.from_hour, config.laundry.until_hour
    ):
        cards.append(_laundry(snapshot, rules, config, now))
    if config.night.enabled and _in_hours(hour, config.night.from_hour, config.night.until_hour):
        cards.append(_night(snapshot, indoor_c, comfort, recommendation, rules, config, now))
    if config.dehumidify.enabled:
        cards.append(_dehumidify(snapshot, indoor_c, indoor_rh, rules, config, hour))
    cards = [card for card in cards if card is not None]
    # 결로 위험이 있을 때는 '널기 좋은 날'이라고 하지 않는다. 실내 건조는 수증기를 더한다.
    if any(card.code == LivingCardCode.CONDENSATION_VENT for card in cards):
        cards = [card for card in cards if card.code != LivingCardCode.LAUNDRY_OK]
    if indoor_ok and indoor.source == "display":
        # D-036: 룸콘·에어컨 표시값은 놓인 자리의 온도라 사람이 있는 곳과 다를 수 있다.
        # 근거 줄에 그렇게 밝힌다.
        cards = [
            replace(
                card,
                basis=tuple(
                    b.replace("직접 입력한", "룸콘·에어컨 표시를 보고 입력한") for b in card.basis
                ),
            )
            for card in cards
        ]
    return cards
