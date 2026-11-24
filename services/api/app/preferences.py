"""가구별 설정 가운데 '환기 시작 온도 조정 제안' 계산 (D-052).

체감 응답으로 기준을 **자동으로 바꾸지 않는다.** 근거와 함께 제안만 만들고, 가구가 수락해야 바뀐다.
근거로 쓰는 것은 직접 입력한 집 안 온도와 함께 남긴 체감 응답뿐이다(추정 온도는 쓰지 않는다).
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select

from app.db.models import ComfortFeedback, RecommendationRow
from app.domain.enums import ComfortFeeling


@dataclass(frozen=True)
class Suggestion:
    suggested_c: float
    direction: str  # lower | raise
    window_days: int
    from_c: float
    to_c: float
    answers: int
    matching: int


def current_start(household, rules) -> float:
    choice = rules.ventilate_choice
    chosen = household.vent_start_c
    if chosen is not None and choice is not None and choice.allowed(chosen):
        return chosen
    return rules.ventilate_indoor_min_c


def _answers(db, household, since):
    """(집 안 온도, 체감) 목록. 직접 입력한 온도로 만든 권고에 붙은 체감만."""
    rows = db.execute(
        select(ComfortFeedback.feeling, RecommendationRow.indoor_json)
        .join(RecommendationRow, RecommendationRow.id == ComfortFeedback.recommendation_id)
        .where(
            ComfortFeedback.household_id == household.id,
            ComfortFeedback.mode == household.mode,
            ComfortFeedback.created_at >= since,
        )
    ).all()
    out = []
    for feeling, indoor in rows:
        if not indoor or indoor.get("source") not in ("manual", "display"):
            continue
        temperature = indoor.get("temperature_c")
        if isinstance(temperature, int | float):
            out.append((float(temperature), feeling))
    return out


def vent_suggestion(db, household, rules, now: datetime) -> Suggestion | None:
    choice = rules.ventilate_choice
    if choice is None:
        return None
    dismissed = household.vent_suggestion_dismissed_at
    if dismissed is not None:
        if dismissed.tzinfo is None:
            dismissed = dismissed.replace(tzinfo=now.tzinfo)
        if now - dismissed < timedelta(days=choice.suggest_cooldown_days):
            return None
    start = current_start(household, rules)
    answers = _answers(db, household, now - timedelta(days=choice.suggest_window_days))

    def judge(low, high, feelings, direction, target):
        if not choice.min_c <= target <= choice.max_c:
            return None
        inside = [f for t, f in answers if low <= t < high]
        matching = sum(1 for f in inside if f in feelings)
        if len(inside) < choice.suggest_min_answers:
            return None
        if matching / len(inside) < choice.suggest_share:
            return None
        return Suggestion(
            target, direction, choice.suggest_window_days, low, high, len(inside), matching
        )

    # 시작 온도 바로 아래에서 덥다고 한 경우가 많다 → 더 일찍(낮은 온도에서) 환기를 권한다.
    lower = judge(
        start - choice.suggest_band_c,
        start,
        (ComfortFeeling.HOT,),
        "lower",
        start - choice.step_c,
    )
    if lower is not None:
        return lower
    # 시작 온도 바로 위에서도 괜찮다고 한 경우가 많다 → 더 늦게(높은 온도에서) 권한다.
    return judge(
        start,
        start + choice.suggest_band_c,
        (ComfortFeeling.OK, ComfortFeeling.COLD),
        "raise",
        start + choice.step_c,
    )
