"""Pure, quality-first development rules (design 19.5, rules v0.1 = QA X1)."""

from datetime import datetime, timedelta
from pathlib import Path

import yaml

from app.context.builder import apply_staleness, indoor_quality
from app.domain.enums import ActionCode as A
from app.domain.enums import ComfortFeeling, HeatingType, Mode, Quality, YesNoUnknown
from app.domain.enums import EnvKey as K
from app.domain.enums import Outcome as O
from app.domain.enums import ReasonCode as R
from app.domain.env import EnvironmentSnapshot, IndoorReading
from app.domain.recommendation import ComfortContext, DemoFlags, RecommendationDraft

from .config import RulesConfig

WEATHER_REQUIRED = (K.TEMP_C, K.PTY, K.WIND_MS)
AIR_REQUIRED = (K.PM10_GRADE, K.PM25_GRADE)
GROUP_REASONS = {
    "weather": (R.WEATHER_DATA_MISSING, R.WEATHER_DATA_STALE),
    "air": (R.AIR_DATA_MISSING, R.AIR_DATA_STALE),
}
FEELING_REASONS = {ComfortFeeling.HOT: R.COMFORT_HOT, ComfortFeeling.COLD: R.COMFORT_COLD}


def load_rules(path: Path) -> RulesConfig:
    return RulesConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


def comfort_hvac(comfort: ComfortContext | None, rules: RulesConfig):
    """Rules v0.1: follow the resident's answer. Returns (action, reasons, title, message).

    No temperature threshold is involved; the answer itself is the trigger.
    """
    if not rules.comfort_based_hvac or comfort is None:
        return None
    if comfort.feeling == ComfortFeeling.HOT:
        if comfort.has_cooling == YesNoUnknown.YES:
            return (
                A.USE_COOLING,
                (R.COMFORT_HOT,),
                "냉방을 켜 보세요",
                "덥다고 하셨어요. 냉방을 켜 보세요.",
            )
        return (
            A.USE_COOLING,
            (R.COMFORT_HOT, R.COOLING_UNAVAILABLE),
            "집 안을 시원하게 해 주세요",
            "덥다고 하셨어요. 냉방기가 없거나 확인되지 않았어요. "
            "어렵다면 '하기 어려워요'로 이유를 남겨 주세요.",
        )
    if comfort.feeling == ComfortFeeling.COLD:
        if comfort.heating_type != HeatingType.UNKNOWN:
            return (
                A.USE_HEATING,
                (R.COMFORT_COLD,),
                "난방을 켜 보세요",
                "춥다고 하셨어요. 난방을 켜 보세요.",
            )
        return (
            A.USE_HEATING,
            (R.COMFORT_COLD, R.HEATING_UNCONFIRMED),
            "집 안을 따뜻하게 해 주세요",
            "춥다고 하셨어요. 난방 방식이 확인되지 않았어요. "
            "어렵다면 '하기 어려워요'로 이유를 남겨 주세요.",
        )
    return None


def evaluate(
    snapshot: EnvironmentSnapshot,
    indoor: IndoorReading | None,
    rules: RulesConfig,
    now: datetime,
    demo_flags: DemoFlags | None = None,
    comfort: ComfortContext | None = None,
) -> RecommendationDraft:
    """Only valid observations confirm conditions, including hazards.

    Outcomes (QA X1): advice / hold (required data missing or stale) / no_match.
    A recent 더워요·추워요 answer never yields KEEP_SETTING.
    """
    if snapshot.mode == Mode.LIVE and demo_flags is not None:
        raise ValueError("demo_flags are only allowed for demo snapshots")
    required = (*WEATHER_REQUIRED, *AIR_REQUIRED)
    valid = {}
    reasons = []
    for key in required:
        missing_code, stale_code = GROUP_REASONS["weather" if key in WEATHER_REQUIRED else "air"]
        value = snapshot.values.get(key)
        if value is not None:
            if value.source.startswith("kma"):
                value = apply_staleness(value, now, rules.stale_after_min.kma)
            elif value.source.startswith("airkorea"):
                value = apply_staleness(value, now, rules.stale_after_min.airkorea)
        if value is not None and value.quality == Quality.STALE:
            reasons.extend((R.REQUIRED_DATA_STALE, stale_code))
        elif (
            value is None
            or value.quality != Quality.VALID
            or value.mode != snapshot.mode
            or (snapshot.mode == Mode.LIVE and value.source == "demo")
        ):
            reasons.extend((R.REQUIRED_DATA_MISSING, missing_code))
        else:
            valid[key] = value.value
    if snapshot.dong_code is None:
        reasons.append(R.REGION_UNKNOWN)
    outdoor_complete = len(valid) == len(required) and snapshot.dong_code is not None
    indoor_ok = indoor is not None and indoor.mode == snapshot.mode
    if indoor_ok and indoor_quality(indoor, rules, now) == Quality.STALE:
        indoor_ok = False
        reasons.extend((R.INDOOR_STALE, R.REQUIRED_DATA_STALE))
    elif not indoor_ok:
        reasons.append(R.INDOOR_STATE_UNKNOWN)
    withheld = [A.VENTILATE] if not outdoor_complete or not indoor_ok else []
    feeling = comfort.feeling if comfort else None
    feeling_reason = FEELING_REASONS.get(feeling)
    hvac = comfort_hvac(comfort, rules)

    def draft(action, outcome, title, message, extra=(), alternatives=(), secondary=None):
        return RecommendationDraft(
            mode=snapshot.mode,
            action_code=action,
            outcome=outcome,
            secondary_action=secondary,
            title=title,
            message=f"{message} 개발용 규칙에 따른 안내입니다.",
            reason_codes=list(dict.fromkeys([*extra, *reasons])),
            alternatives=list(alternatives),
            withheld=withheld,
            data_status=snapshot.data_status,
            rule_version=rules.rule_version,
            created_at=now,
            valid_until=now + timedelta(minutes=rules.recommendation_valid_min),
        )

    if demo_flags and demo_flags.heat_alert:
        return draft(
            A.USE_COOLING,
            O.ADVICE,
            "냉방을 먼저 확인해 주세요",
            "시연용 폭염 주의 상황입니다. 사용할 수 있는 냉방기기를 확인해 주세요.",
            (R.DEMO_HEAT_ALERT,),
        )
    if demo_flags and demo_flags.cold_alert:
        return draft(
            A.USE_HEATING,
            O.ADVICE,
            "난방을 먼저 확인해 주세요",
            "시연용 한파 주의 상황입니다. 사용할 수 있는 난방기기를 확인해 주세요.",
            (R.DEMO_COLD_ALERT,),
        )
    hazards = []
    if K.PTY in valid and valid[K.PTY] != 0:
        hazards.append(R.PRECIPITATION)
    if any(
        key in valid and valid[key] >= rules.air_grade_block_at
        for key in (K.PM10_GRADE, K.PM25_GRADE)
    ):
        hazards.append(R.AIR_QUALITY_BAD)
    if K.WIND_MS in valid and valid[K.WIND_MS] >= rules.wind_limit_ms:
        hazards.append(R.STRONG_WIND)
    if hazards:
        if A.VENTILATE not in withheld:
            withheld.append(A.VENTILATE)
        message = "확인된 비·먼지·바람 조건 때문에 지금은 환기를 권하지 않습니다."
        # Overlap with v0.1: keep the close-window reason and show the HVAC advice with it.
        return draft(
            A.CLOSE_WINDOW,
            O.ADVICE,
            "창문을 닫아 주세요",
            f"{message} {hvac[3]}" if hvac else message,
            (*hazards, *(hvac[1] if hvac else ())),
            ("창문을 닫은 뒤 덥거나 추운지 확인해 주세요.", "최신 바깥 정보를 다시 확인해 주세요."),
            secondary=hvac[0] if hvac else None,
        )
    # 추워요 (v0.1): opening windows to a cooler outside is not offered; heating comes first.
    if hvac and feeling == ComfortFeeling.COLD:
        return draft(hvac[0], O.ADVICE, hvac[2], hvac[3], hvac[1])
    if not withheld and valid[K.TEMP_C] <= indoor.temperature_c - rules.ventilate_temp_margin_c:
        return draft(
            A.VENTILATE,
            O.ADVICE,
            "창문을 열어 환기해 보세요",
            "바깥이 실내보다 서늘하고 비·먼지·바람 조건이 확인되었습니다.",
            (R.OUTDOOR_COOLER,),
        )
    if hvac:
        return draft(hvac[0], O.ADVICE, hvac[2], hvac[3], hvac[1])
    feeling_extra = (feeling_reason,) if feeling_reason else ()
    if not outdoor_complete:
        return draft(
            A.HOLD_DATA_MISSING,
            O.HOLD,
            "필요한 자료가 없어 환기 안내를 쉬고 있어요",
            "바깥 자료가 없거나 오래돼 환기 여부를 판단하지 않았습니다. "
            "창문을 열기 전에 바깥 상태를 직접 확인하고, 덥거나 추운지 알려 주세요.",
            feeling_extra,
        )
    if not indoor_ok and feeling_reason:
        return draft(
            A.HOLD_DATA_MISSING,
            O.HOLD,
            "집 안 온도를 몰라 환기 안내를 쉬고 있어요",
            "집 안 온도를 입력하면 바깥과 비교해 안내할 수 있습니다.",
            feeling_extra,
        )
    if not indoor_ok and feeling is None:
        return draft(
            A.CHECK_COMFORT,
            O.HOLD,
            "덥거나 추운지 알려 주세요",
            "최근 실내 정보가 없습니다. 바깥 정보는 참고만 하고 실내 온도나 체감을 확인해 주세요.",
        )
    if feeling_reason:
        # QA X1-3: never "바꿀 것이 없어요" after 더워요/추워요.
        return draft(
            A.CHECK_COMFORT,
            O.NO_MATCH,
            "지금 규칙으로는 따로 권할 행동이 없어요",
            "체감을 남겨 주셨지만 개발용 규칙에 맞는 안내가 없습니다. "
            "냉난방이나 환기는 직접 판단해 주세요.",
            (R.NO_CONDITION_MATCHED, feeling_reason),
        )
    return draft(
        A.KEEP_SETTING,
        O.NO_MATCH,
        "지금은 특별히 바꿀 것이 없어요",
        "지금은 환기를 권할 조건이 확인되지 않았습니다.",
        (R.NO_CONDITION_MATCHED,),
    )
