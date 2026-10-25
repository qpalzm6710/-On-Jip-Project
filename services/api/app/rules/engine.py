"""Pure, quality-first development rules (design 19.5)."""

from datetime import datetime, timedelta
from pathlib import Path

import yaml

from app.context.builder import apply_staleness, indoor_quality
from app.domain.enums import ActionCode as A
from app.domain.enums import EnvKey as K
from app.domain.enums import Mode, Quality
from app.domain.enums import ReasonCode as R
from app.domain.env import EnvironmentSnapshot, IndoorReading
from app.domain.recommendation import DemoFlags, RecommendationDraft

from .config import RulesConfig


def load_rules(path: Path) -> RulesConfig:
    return RulesConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


def evaluate(
    snapshot: EnvironmentSnapshot,
    indoor: IndoorReading | None,
    rules: RulesConfig,
    now: datetime,
    demo_flags: DemoFlags | None = None,
) -> RecommendationDraft:
    """Only valid observations confirm conditions, including hazards."""
    if snapshot.mode == Mode.LIVE and demo_flags is not None:
        raise ValueError("demo_flags are only allowed for demo snapshots")
    required = (K.TEMP_C, K.PTY, K.WIND_MS, K.PM10_GRADE, K.PM25_GRADE)
    valid = {}
    reasons = []
    for key in required:
        value = snapshot.values.get(key)
        if value is not None:
            if value.source.startswith("kma"):
                value = apply_staleness(value, now, rules.stale_after_min.kma)
            elif value.source.startswith("airkorea"):
                value = apply_staleness(value, now, rules.stale_after_min.airkorea)
        if value is not None and value.quality == Quality.STALE:
            reasons.append(R.REQUIRED_DATA_STALE)
        elif (
            value is None
            or value.quality != Quality.VALID
            or value.mode != snapshot.mode
            or (snapshot.mode == Mode.LIVE and value.source == "demo")
        ):
            reasons.append(R.REQUIRED_DATA_MISSING)
        else:
            valid[key] = value.value
    if snapshot.dong_code is None:
        reasons.append(R.REGION_UNKNOWN)
    indoor_ok = indoor is not None and indoor.mode == snapshot.mode
    if indoor_ok and indoor_quality(indoor, rules, now) == Quality.STALE:
        indoor_ok = False
        reasons.extend((R.INDOOR_STALE, R.REQUIRED_DATA_STALE))
    elif not indoor_ok:
        reasons.append(R.INDOOR_STATE_UNKNOWN)
    withheld = (
        [A.VENTILATE]
        if len(valid) != len(required) or not indoor_ok or snapshot.dong_code is None
        else []
    )

    def draft(action, title, message, extra=(), alternatives=()):
        return RecommendationDraft(
            mode=snapshot.mode,
            action_code=action,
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
            "냉방을 먼저 확인해 주세요",
            "시연용 폭염 주의 상황입니다. 사용할 수 있는 냉방기기를 확인해 주세요.",
            (R.DEMO_HEAT_ALERT,),
        )
    if demo_flags and demo_flags.cold_alert:
        return draft(
            A.USE_HEATING,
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
        return draft(
            A.CLOSE_WINDOW,
            "창문을 닫아 주세요",
            "확인된 비·먼지·바람 조건 때문에 지금은 환기를 권하지 않습니다.",
            hazards,
            ("창문을 닫은 뒤 덥거나 추운지 확인해 주세요.", "최신 바깥 정보를 다시 확인해 주세요."),
        )
    if not withheld and valid[K.TEMP_C] <= indoor.temperature_c - rules.ventilate_temp_margin_c:
        return draft(
            A.VENTILATE,
            "창문을 열어 환기해 보세요",
            "바깥이 실내보다 서늘하고 비·먼지·바람 조건이 확인되었습니다.",
            (R.OUTDOOR_COOLER,),
        )
    if not indoor_ok:
        return draft(
            A.CHECK_COMFORT,
            "덥거나 추운지 알려 주세요",
            "최근 실내 정보가 없습니다. 바깥 정보는 참고만 하고 실내 온도나 체감을 확인해 주세요.",
        )
    return draft(
        A.KEEP_SETTING,
        "현재 상태와 체감을 확인해 주세요",
        "지금은 환기를 권할 조건이 확인되지 않았습니다. "
        "자료가 부족하거나 오래됐다면 새 정보를 확인해 주세요.",
        (R.NO_CONDITION_MATCHED,),
    )
