"""홈의 '이어서 할 행동' (DECISIONS D-090). 지금 추천과, 예보로 미리 알 수 있는 다음 행동을 낸다.

화면과 알림이 같은 근거를 쓰게 한다.
- 환기 좋은 시각은 저녁 예고 알림(D-054)과 같은 함수(`ventilation_preview`)로 찾는다:
  예보 기온이 (환기 시작 온도 − 여유) 이하이고, 비가 없고, 바깥 공기가 습하지 않은 첫 시각.
- 냉방은 판단 엔진이 보조 행동으로 함께 낸 경우에만 싣는다. 엔진의 보조 행동은 '지금 함께 할 일'
  이라서 시각을 붙이지 않는다(예보에서 가장 더운 때로 미루지 않는다).
- 새 기준 숫자를 만들지 않는다. 기준은 모두 `config/rules_v0.yaml` 에 있는 값이다.
- 예보가 없거나 오래됐으면 시각을 지어내지 않는다(환기 항목을 싣지 않는다).
"""

from dataclasses import dataclass
from datetime import datetime

from app import notify
from app.context import builder
from app.domain.enums import ActionCode, EnvKey, Quality
from app.rules import engine as rule_engine

# 지금 할 일 / 판단 엔진의 보조 행동(냉방) / 예보로 찾은 환기 시각
BASIS_NOW = "now"
BASIS_COOLING = "secondary_cooling"
BASIS_VENTILATION = "forecast_ventilation"


@dataclass(frozen=True)
class TimelineItem:
    at: datetime | None  # 지금 할 일과 지금 함께 할 일은 None
    action_code: str
    basis: str
    temp_c: float | None = None  # 그 시각의 예보 기온
    muggy: bool = False  # 환기는 되지만 바깥 공기가 조금 습하다(D-065)


def _valid_forecast(snapshot):
    forecast = snapshot.forecast
    return forecast if forecast is not None and forecast.quality == Quality.VALID else None


def outdoor_temp_now(snapshot, rules, now) -> float | None:
    """지금 바깥 기온. 믿을 수 있는 관측(유효하고 오래되지 않음)이 아니면 None."""
    value = snapshot.values.get(EnvKey.TEMP_C)
    if value is None:
        return None
    value = builder.apply_staleness(value, now, rules.stale_after_min.kma)
    return value.value if value.quality == Quality.VALID and value.value is not None else None


def ventilation_preview(
    *, recommendation, snapshot, indoor, comfort, rules, safety_reason_codes, vent_start_c, now
):
    """예보에서 창문 열기 좋아지는 첫 시각(notify.Preview). 예고할 것이 없으면 None.

    저녁 예고 알림과 홈의 '이어서 할 행동'이 함께 쓴다. 한쪽만 고치지 않는다.
    """
    # 이미 환기를 권하고 있거나 위험 단계면 예고가 필요 없다.
    if recommendation.action_code == ActionCode.VENTILATE or any(
        code in safety_reason_codes for code in recommendation.reason_codes
    ):
        return None
    forecast = _valid_forecast(snapshot)
    if forecast is None:
        return None
    start_c, _ = rule_engine.ventilation_start_c(snapshot, rules, vent_start_c)
    if (
        indoor is not None
        and builder.indoor_quality(indoor, rules, now) == Quality.VALID
        and indoor.temperature_c < start_c
    ):
        return None  # 직접 잰 집 안이 이미 선선하다
    threshold_c = start_c - rules.ventilate_temp_margin_c
    # D-093: 예고는 '바깥이 기준까지 내려갈 것'을 알리는 말이다. 지금 바깥이 이미 기준 이하면
    # (겨울·선선한 날) 예고할 변화가 없다. 지금 기온을 확인할 수 없을 때도 조건을 세우지 않는다.
    outdoor_c = outdoor_temp_now(snapshot, rules, now)
    if outdoor_c is None or outdoor_c <= threshold_c:
        return None
    return notify.find_preview(
        forecast_hours=forecast.hours,
        threshold_c=threshold_c,
        # D-065: 오늘 '끈적해요'를 남긴 가구에는 '환기 좋음' 단계의 시각만 예고한다.
        dry_enough=lambda temp, humidity: rule_engine.outdoor_air_dry_enough(
            temp, humidity, rules, strict=bool(comfort and comfort.sticky_today)
        ),
        muggy=lambda temp, humidity: rule_engine.outdoor_dew_tier(temp, humidity, rules) == "muggy",
        now=now,
    )


def build_timeline(
    *, recommendation, snapshot, indoor, comfort, rules, safety_reason_codes, vent_start_c, now
) -> list[TimelineItem]:
    """지금 할 일 → 이어서 할 일. 이어서 할 일이 없으면 빈 목록이다.

    지금 한 줄만 있으면 홈 카드와 같은 말이라서 싣지 않는다.
    """
    action = recommendation.action_code
    if action == ActionCode.HOLD_DATA_MISSING:
        return []
    later: list[TimelineItem] = []
    cooling = ActionCode.USE_COOLING
    if recommendation.secondary_action == cooling and action != cooling:
        later.append(TimelineItem(at=None, action_code=cooling, basis=BASIS_COOLING))
    # 창문을 닫으라고 한 때(비·먼지·강풍)는 뒤의 환기를 미리 말하지 않는다. 먼지는 예보에 없다.
    if action != ActionCode.CLOSE_WINDOW:
        preview = ventilation_preview(
            recommendation=recommendation,
            snapshot=snapshot,
            indoor=indoor,
            comfort=comfort,
            rules=rules,
            safety_reason_codes=safety_reason_codes,
            vent_start_c=vent_start_c,
            now=now,
        )
        if preview is not None:
            later.append(
                TimelineItem(
                    at=preview.at,
                    action_code=ActionCode.VENTILATE,
                    basis=BASIS_VENTILATION,
                    temp_c=preview.temp_c,
                    muggy=preview.muggy,
                )
            )
    if not later:
        return []
    return [TimelineItem(at=None, action_code=action, basis=BASIS_NOW), *later]
