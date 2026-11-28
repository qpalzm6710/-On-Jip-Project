"""하절기 폭염 대응 4단계 행동 판단 엔진 (rules v1.0, DECISIONS D-024).

확정본(2026-10-29)의 4단계 기준:
  [1단계] 창문 환기 골든타임  실내 ≥ 26℃ & 외기 ≤ 실내 − 1.5℃ & 습도 조건 & 비·먼지 없음
              습도 조건은 실내 습도를 알면 이슬점 비교, 모르면 외기 습도 < 70% (D-029)
  [2단계] 열기 유입 사전 차단  바깥이 집 안보다 더워짐 → 창문 닫고 커튼
  [3단계] 필수 냉방 가동      자연 환기 불가 & 실내 ≥ 28℃ (주의 임계선)
  [4단계] 폭염 안전 가드레일  실내 ≥ 30℃ (위험 임계선) → 절감보다 생명 보호 최우선

우선순위는 생명 보호 > 환기 차단 사유 > 자연 환기 > 필수 냉방 > 열기 차단 순이다.
[4단계]만은 외기 자료가 없어도 판단한다(실내 온도만으로 위험이 성립하므로). 나머지 단계는
확인된 관측만으로 조건을 성립시킨다. 기준값은 config/rules_v0.yaml에만 둔다 (AGENTS.md 6).
"""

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
from app.psychro import dew_point_c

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


def _fresh(snapshot: EnvironmentSnapshot, key: K, rules: RulesConfig, now: datetime):
    """Return the observed value only when it is valid, fresh and from this mode, else None."""
    value = snapshot.values.get(key)
    if value is None:
        return None
    if value.source.startswith("kma"):
        value = apply_staleness(value, now, rules.stale_after_min.kma)
    elif value.source.startswith("airkorea"):
        value = apply_staleness(value, now, rules.stale_after_min.airkorea)
    if value.quality != Quality.VALID or value.mode != snapshot.mode:
        return None
    if snapshot.mode == Mode.LIVE and value.source == "demo":
        return None
    return value.value


def comfort_band(mean_c: float, cfg) -> tuple[float, float]:
    """D-048: 적응형 쾌적 범위(℃). 쾌적 온도 = slope × 평균 + intercept, 그 ±half_width."""
    center = cfg.slope * mean_c + cfg.intercept_c
    return center - cfg.half_width_c, center + cfg.half_width_c


def ventilation_start_c(
    snapshot: EnvironmentSnapshot, rules: RulesConfig, chosen_c: float | None = None
) -> tuple[float, bool]:
    """(환기 시작 실내 온도, 적응형을 썼는가). 위로는 올리지 않는다(D-048).

    D-052: 가구가 고른 값(chosen_c)이 허용 범위 안이면 고정 기준(26℃) 자리에 그 값을 쓴다.
    """
    base = rules.ventilate_indoor_min_c
    choice = rules.ventilate_choice
    if chosen_c is not None and choice is not None and choice.allowed(chosen_c):
        base = chosen_c
    cfg = rules.adaptive_ventilation
    mean = snapshot.outdoor_mean_7d
    if (
        cfg is None
        or not cfg.enabled
        or mean is None
        or mean.quality != Quality.VALID
        or mean.value is None
        or not cfg.mean_min_c <= mean.value <= cfg.mean_max_c
    ):
        return base, False
    _, upper = comfort_band(mean.value, cfg)
    start = min(upper, base)
    return start, start < base


def outdoor_dew_tier(temp_c, humidity_pct, rules: RulesConfig) -> str | None:
    """집 안 습도를 모를 때 보는 바깥 공기의 습한 정도 (D-058, D-065).

    "good"(환기 좋음) | "muggy"(환기 가능하나 꿉꿉할 수 있음) | "humid"(환기보다 제습·냉방).
    확인되지 않은 값이면 None — 조건을 성립시키지 않는다(AGENTS.md 3).
    바깥 이슬점 상한이 설정돼 있으면 절대 수분량으로, 없으면 종전의 외기 상대습도 상한으로 본다.
    """
    if temp_c is None or humidity_pct is None or not 0 < humidity_pct <= 100:
        return None
    cap = rules.ventilate_outdoor_dewpoint_max_c
    if cap is None:
        return "good" if humidity_pct < rules.ventilate_humidity_max_pct else "humid"
    dew = dew_point_c(temp_c, humidity_pct)
    if dew > cap:
        return "humid"
    comfort = rules.ventilate_outdoor_dewpoint_comfort_c
    return "muggy" if comfort is not None and dew > comfort else "good"


def outdoor_air_dry_enough(temp_c, humidity_pct, rules: RulesConfig, *, strict=False) -> bool:
    """집 안 습도를 모를 때의 습도 조건. strict 면 '환기 좋음' 단계만 통과시킨다(D-065)."""
    tier = outdoor_dew_tier(temp_c, humidity_pct, rules)
    return tier == "good" or (tier == "muggy" and not strict)


def comfort_hvac(comfort: ComfortContext | None, rules: RulesConfig):
    """Secondary rule: follow the resident's answer. Returns (action, reasons, title, message).

    No temperature threshold is involved; the answer itself is the trigger. Used when none of
    the four temperature stages matched.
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
        # D-046: 냉방기가 '있어요'가 아니면 냉방을 권하지 않는다.
        return (
            A.HEAT_WARNING,
            (R.COMFORT_HOT, R.COOLING_UNAVAILABLE),
            "더위에 조심해 주세요",
            "덥다고 하셨어요. 햇빛을 가리고 물을 자주 드세요.",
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
    estimate=None,
    vent_start_chosen_c: float | None = None,
) -> RecommendationDraft:
    """Only valid observations confirm conditions, except the [4단계] life-safety guardrail.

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
    indoor_c = indoor.temperature_c if indoor_ok else None

    def draft(action, outcome, title, message, extra=(), alternatives=(), secondary=None):
        return RecommendationDraft(
            mode=snapshot.mode,
            action_code=action,
            outcome=outcome,
            secondary_action=secondary,
            title=title,
            message=message,
            reason_codes=list(dict.fromkeys([*extra, *reasons])),
            alternatives=list(alternatives),
            withheld=withheld,
            data_status=snapshot.data_status,
            rule_version=rules.rule_version,
            created_at=now,
            valid_until=now + timedelta(minutes=rules.recommendation_valid_min),
        )

    # D-046: 냉방기를 '있어요'로 답하지 않은 가구에는 냉방을 권하지 않는다.
    no_cooling = comfort is not None and comfort.has_cooling != YesNoUnknown.YES

    if demo_flags and demo_flags.heat_alert:
        if no_cooling:
            return draft(
                A.HEAT_WARNING,
                O.ADVICE,
                "더위에 각별히 조심해 주세요",
                "시연용 폭염 주의 상황입니다. 물을 자주 드시고 햇빛을 가려 주세요.",
                (R.DEMO_HEAT_ALERT, R.COOLING_UNAVAILABLE),
            )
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

    # ── [4단계] 폭염 안전 가드레일 ───────────────────────────────────────────
    # 위험 임계선은 실내 온도만으로 성립하므로 외기 자료가 없어도 판단한다.
    # 절감보다 생명 보호를 먼저 안내하기 위해 다른 모든 단계보다 앞선다.
    if indoor_c is not None and indoor_c >= rules.heat_guardrail_indoor_c:
        if A.VENTILATE not in withheld:
            withheld.append(A.VENTILATE)
        # D-046: 무더위쉼터 안내(GO_SHELTER)는 뺐다. 냉방기가 '있어요'가 아니면 냉방을 권하지 않고
        # 안전 수칙만 알린다.
        if no_cooling:
            return draft(
                A.HEAT_WARNING,
                O.ADVICE,
                "지금 집 안이 위험한 온도예요",
                f"집 안이 {indoor_c:g}℃까지 올랐어요. 참으면 위험한 온도예요. "
                "물을 자주 드시고, 어지럽거나 몸이 안 좋으면 "
                "주변에 도움을 요청하거나 119에 연락해 주세요.",
                (R.HEAT_RISK_GUARDRAIL, R.COOLING_UNAVAILABLE),
                ("냉방기가 있으시면 '우리 집'에서 '있어요'로 바꿔 주세요.",),
            )
        return draft(
            A.USE_COOLING,
            O.ADVICE,
            "지금은 꼭 냉방을 켜 주세요",
            f"집 안이 {indoor_c:g}℃까지 올랐어요. 참으면 위험한 온도예요. "
            "요금보다 건강이 먼저예요. 지금은 안심하고 냉방을 켜 주세요.",
            (R.HEAT_RISK_GUARDRAIL,),
            ("물을 자주 드세요.", "냉방이 어려우시면 '하기 어려워요'로 알려 주세요."),
        )

    # ── 환기를 막는 확인된 외부 조건 (비·미세먼지·강풍) ─────────────────────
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

    # ── [1단계] 창문 환기 골든타임의 성립 여부 ───────────────────────────────
    # 습도는 환기 판단에만 필요하다. 확인되지 않으면 환기를 권하지 않을 뿐,
    # 다른 단계는 그대로 판단한다 (결측을 '좋음'으로 바꾸지 않는다, AGENTS.md 3).
    #
    # 습도 조건은 두 갈래다 (D-029). 상대습도는 온도의 함수라 실내·실외를 직접 비교할 수 없으므로,
    # 실내 습도를 아는 가구는 이슬점(수증기량)으로 비교한다. 실내 습도를 모르는 가구는 비교할
    # 대상이 없으므로 확정본의 외기 습도 상한을 그대로 쓴다(실내 습도를 추정해 채우지 않는다).
    humidity = _fresh(snapshot, K.HUMIDITY_PCT, rules, now)
    indoor_rh = indoor.humidity_pct if indoor_ok else None
    # D-048: 환기 시작 온도를 계절(최근 7일 평균기온)에 맞춘다. 쓸 수 없으면 고정 기준.
    vent_start_c, adaptive_used = ventilation_start_c(snapshot, rules, vent_start_chosen_c)
    can_ventilate = False
    vent_block = None
    drier_outside = False  # 이슬점 비교로 "바깥 공기가 더 건조함"이 확인됐는가
    if outdoor_complete and indoor_ok and not hazards:
        if indoor_c < vent_start_c:
            vent_block = R.INDOOR_TOO_COOL_TO_VENT
        elif humidity is None or humidity <= 0:
            # 외기 습도 0 이하는 관측될 수 없는 값이다. 확인되지 않은 것으로 본다.
            vent_block = R.WEATHER_DATA_MISSING
        elif indoor_rh is not None:
            outdoor_dew = dew_point_c(valid[K.TEMP_C], humidity)
            indoor_dew = dew_point_c(indoor_c, indoor_rh)
            if outdoor_dew > indoor_dew - rules.ventilate_dewpoint_margin_c:
                vent_block = R.OUTDOOR_HUMID
            elif valid[K.TEMP_C] <= indoor_c - rules.ventilate_temp_margin_c:
                can_ventilate = True
                drier_outside = True
        elif rules.ventilate_requires_indoor_humidity:
            # D-036: 습도 없는 입력(룸콘·에어컨 표시값)으로는 수증기량을 비교할 수 없다.
            # 외기 습도만 보고 열라고 하지 않고 판단을 보류한다.
            vent_block = R.INDOOR_HUMIDITY_UNKNOWN
        elif humidity >= rules.ventilate_humidity_max_pct:
            vent_block = R.OUTDOOR_HUMID
        elif valid[K.TEMP_C] <= indoor_c - rules.ventilate_temp_margin_c:
            can_ventilate = True

    # ── D-051 추정 실내온도로 보는 [1단계] 환기·[2단계] 열기 차단 ─────────────────
    # 직접 입력한 집 안 온도가 없을 때만 쓴다. 추정의 낮은 쪽으로 환기 필요를, 높은 쪽으로 열기
    # 차단을 봐서 틀리더라도 권하지 않는 쪽으로 틀린다. [3·4단계]는 추정으로 판단하지 않는다.
    # 집 안 습도를 모르므로 습도 조건은 바깥 이슬점 상한으로 본다(D-058).
    est_cfg = rules.indoor_estimate
    est_ventilate = est_block_heat = est_humid = est_muggy = False
    sticky = bool(comfort and comfort.sticky_today)
    if (
        estimate is not None
        and est_cfg is not None
        and est_cfg.enabled
        and not indoor_ok
        and outdoor_complete
        and not hazards
    ):
        low = estimate.low(est_cfg.extra_margin_c)
        high = estimate.high(est_cfg.extra_margin_c)
        outdoor_c = valid[K.TEMP_C]
        tier = outdoor_dew_tier(outdoor_c, humidity, rules)
        cool_enough = low >= vent_start_c and outdoor_c <= low - rules.ventilate_temp_margin_c
        # D-065: 오늘 '끈적해요'를 남긴 가구에는 '환기 좋음' 단계에서만 환기를 권한다.
        if cool_enough and outdoor_air_dry_enough(outdoor_c, humidity, rules, strict=sticky):
            est_ventilate = True
            est_muggy = tier == "muggy"
        elif cool_enough and tier is not None:
            # 온도는 맞지만 바깥이 습하다.
            # 환기 대신 제습·냉방을 안내한다(권고 행동은 만들지 않는다).
            est_humid = True
        elif (
            low >= rules.ventilate_indoor_min_c and outdoor_c >= high + rules.heat_ingress_margin_c
        ):
            est_block_heat = True

    def estimated(action_withheld: bool):
        """추정으로 안내할 때: '집 안 상태 모름' 사유를 '추정으로 판단'으로 바꾼다."""
        for code in (R.INDOOR_STATE_UNKNOWN, R.INDOOR_STALE, R.REQUIRED_DATA_STALE):
            while code in reasons:
                reasons.remove(code)
        if not action_withheld and A.VENTILATE in withheld:
            withheld.remove(A.VENTILATE)

    # [3단계] 필수 냉방: 자연 환기로 해결되지 않고 주의 임계선에 도달한 경우.
    # 환기 가능 여부를 확인하려면 외기 자료가 있어야 한다(D-012: 환기 가능하면 환기 우선).
    cooling_required = (
        outdoor_complete
        and indoor_c is not None
        and indoor_c >= rules.cooling_required_indoor_c
        and not can_ventilate
    )

    if hazards:
        if A.VENTILATE not in withheld:
            withheld.append(A.VENTILATE)
        base = "확인된 비·먼지·바람 조건 때문에 지금은 환기를 권하지 않습니다."
        if cooling_required and no_cooling:
            # D-046: 냉방기가 '있어요'가 아니면 냉방을 권하지 않는다.
            return draft(
                A.CLOSE_WINDOW,
                O.ADVICE,
                "창문을 닫아 주세요",
                f"{base} 집 안이 {indoor_c:g}℃라 더워지고 있어요. 햇빛을 가리고 물을 자주 드세요.",
                (*hazards, R.COOLING_REQUIRED, R.COOLING_UNAVAILABLE),
                ("창문을 닫은 뒤 더운지 알려 주세요.", "최신 바깥 정보를 다시 확인해 주세요."),
            )
        if cooling_required:
            return draft(
                A.CLOSE_WINDOW,
                O.ADVICE,
                "창문을 닫고 냉방을 켜 주세요",
                f"{base} 집 안이 {indoor_c:g}℃라 창문을 열어 식히기 어려워요. "
                "지금은 참지 말고 냉방을 켜 주세요.",
                (*hazards, R.COOLING_REQUIRED),
                ("창문을 닫은 뒤 더운지 알려 주세요.", "최신 바깥 정보를 다시 확인해 주세요."),
                secondary=A.USE_COOLING,
            )
        # 체감 기반 보조 안내가 있으면 창문 닫기와 함께 보여 준다.
        return draft(
            A.CLOSE_WINDOW,
            O.ADVICE,
            "창문을 닫아 주세요",
            f"{base} {hvac[3]}" if hvac else base,
            (*hazards, *(hvac[1] if hvac else ())),
            ("창문을 닫은 뒤 덥거나 추운지 확인해 주세요.", "최신 바깥 정보를 다시 확인해 주세요."),
            secondary=hvac[0] if hvac else None,
        )

    # 추워요 (동절기는 Phase 2): 더 시원한 바깥으로 창문을 여는 안내는 하지 않는다.
    if hvac and feeling == ComfortFeeling.COLD:
        return draft(hvac[0], O.ADVICE, hvac[2], hvac[3], hvac[1])

    # ── [1단계] 창문 환기 골든타임 ───────────────────────────────────────────
    if can_ventilate:
        gap = indoor_c - valid[K.TEMP_C]
        return draft(
            A.VENTILATE,
            O.ADVICE,
            "창문을 열어 환기해 보세요",
            f"바깥이 집 안보다 {gap:.1f}℃ 시원해요. "
            + ("공기도 더 보송해요. " if drier_outside else "")
            + "비·먼지·바람 조건도 괜찮아요. "
            "창문을 열어 요금 걱정 없이 열기를 식혀 보세요.",
            (R.OUTDOOR_COOLER,),
        )

    if est_ventilate:
        estimated(action_withheld=False)
        return draft(
            A.VENTILATE,
            O.ADVICE,
            "창문을 열어 환기해 보세요",
            "지금은 바깥이 집 안보다 시원할 것으로 보여요. 비·먼지·바람 조건도 괜찮아요. "
            "창문을 열어 요금 걱정 없이 열기를 식혀 보세요. "
            + ("다만 바깥 공기가 조금 습해서 꿉꿉할 수 있어요. " if est_muggy else "")
            + "집 안 온도는 재지 않고 추정한 값이라, 온도를 입력하면 더 정확하게 안내해요.",
            (R.OUTDOOR_COOLER, R.INDOOR_ESTIMATED, *((R.OUTDOOR_MUGGY,) if est_muggy else ())),
            (
                *(("꿉꿉하면 창문을 닫고 제습이나 냉방을 써 보세요.",) if est_muggy else ()),
                "집 안 온도를 입력하면 더 정확해요.",
            ),
        )

    # ── [3단계] 필수 냉방 가동 (주의 임계선) ────────────────────────────────
    if cooling_required:
        if no_cooling:
            # D-046: 냉방기가 '있어요'가 아니면 냉방을 권하지 않는다.
            return draft(
                A.HEAT_WARNING,
                O.ADVICE,
                "집 안이 더워지고 있어요",
                f"집 안이 {indoor_c:g}℃인데 바깥이 더 시원하지 않아 창문을 열어도 식지 않아요. "
                "햇빛을 가리고 물을 자주 드세요.",
                (R.COOLING_REQUIRED, R.COOLING_UNAVAILABLE),
            )
        extra = (R.COOLING_REQUIRED,)
        return draft(
            A.USE_COOLING,
            O.ADVICE,
            "지금은 냉방을 켜 주세요",
            f"집 안이 {indoor_c:g}℃인데 바깥이 더 시원하지 않아 창문을 열어도 식지 않아요. "
            "지금은 참지 말고 냉방을 켜 주세요.",
            extra,
            ("냉방이 어려우시면 '하기 어려워요'로 알려 주세요.",),
        )

    # ── [2단계] 열기 유입 사전 차단 ─────────────────────────────────────────
    if (
        outdoor_complete
        and indoor_c is not None
        and indoor_c >= rules.ventilate_indoor_min_c
        and valid[K.TEMP_C] >= indoor_c + rules.heat_ingress_margin_c
    ):
        if A.VENTILATE not in withheld:
            withheld.append(A.VENTILATE)
        gap = valid[K.TEMP_C] - indoor_c
        return draft(
            A.BLOCK_HEAT,
            O.ADVICE,
            "창문을 닫고 햇빛을 가려 주세요",
            f"바깥이 집 안보다 {gap:.1f}℃ 더워요. 창문을 열면 열기가 들어와요. "
            "창문을 닫고 커튼을 쳐서 열기를 막아 주세요.",
            (R.HEAT_INGRESS,),
            ("집 안이 더워지면 알려 주세요.",),
        )

    # 체감 '더워요'가 있으면 그 답을 따르는 안내가 먼저다(추정보다 거주자의 답이 앞선다).
    if est_block_heat and not hvac:
        estimated(action_withheld=True)
        return draft(
            A.BLOCK_HEAT,
            O.ADVICE,
            "창문을 닫고 햇빛을 가려 주세요",
            "지금은 바깥이 집 안보다 더울 것으로 보여요. 창문을 열면 열기가 들어와요. "
            "창문을 닫고 커튼을 쳐서 열기를 막아 주세요. "
            "집 안 온도는 재지 않고 추정한 값이에요.",
            (R.HEAT_INGRESS, R.INDOOR_ESTIMATED),
            ("집 안이 더워지면 알려 주세요.", "집 안 온도를 입력하면 더 정확해요."),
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
    if est_humid:
        # D-065: 바깥이 시원하지만 습하다.
        # 추정으로는 냉방을 권하지 않으므로(D-051) 행동을 정해 주지 않고,
        # 창문을 열면 더 꿉꿉해질 수 있다는 것과 덥다면 무엇이 나은지만 알린다.
        estimated(action_withheld=True)
        return draft(
            A.KEEP_SETTING,
            O.NO_MATCH,
            "지금은 창문을 열기엔 바깥이 습해요",
            "바깥이 시원해 보여도 공기가 습해서 창문을 열면 더 꿉꿉해질 수 있어요. "
            "덥다면 환기보다 제습이나 냉방이 나아요. "
            "집 안 온도는 재지 않고 추정한 값이에요.",
            (R.NO_CONDITION_MATCHED, R.OUTDOOR_HUMID, R.INDOOR_ESTIMATED),
            ("집 안 온도와 습도를 입력하면 더 정확해요.",),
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
            "체감을 남겨 주셨지만 지금 기준에 맞는 안내가 없습니다. "
            "냉난방이나 환기는 직접 판단해 주세요.",
            (R.NO_CONDITION_MATCHED, feeling_reason),
        )
    extra = (R.NO_CONDITION_MATCHED, vent_block) if vent_block else (R.NO_CONDITION_MATCHED,)
    return draft(
        A.KEEP_SETTING,
        O.NO_MATCH,
        "지금은 특별히 바꿀 것이 없어요",
        "지금은 환기나 냉방을 권할 조건이 확인되지 않았습니다.",
        extra,
    )
