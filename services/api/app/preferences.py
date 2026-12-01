"""가구별 설정 가운데 '환기 시작 온도 조정 제안' 계산 (D-052, D-064).

체감 응답으로 기준을 **자동으로 바꾸지 않는다.** 근거와 함께 제안만 만들고, 가구가 수락해야 바뀐다.
근거로 쓰는 것은 직접 입력한 집 안 온도와 함께 남긴 체감 응답뿐이다(추정 온도는 쓰지 않는다).

D-064 (멘토 답변 2026-11-26): 몇 번의 우연한 응답에 제안이 뜨지 않게 조건을 조였다.
  · 서로 다른 날에 모인 응답만 근거로 본다(하루에 몰린 응답으로는 제안하지 않는다).
  · 냉방 중에 남긴 '추워요'는 에어컨 때문일 수 있어 뺀다.
  · 제안은 일정 기간에 한 번만 한다(넘긴 뒤뿐 아니라 수락한 뒤에도 쉰다).
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select

from app.db.models import ActionEvent, ComfortFeedback, PreferenceEvent, RecommendationRow
from app.domain.enums import ActionCode, ActionResponse, ComfortFeeling

KST = ZoneInfo("Asia/Seoul")
SUGGESTION_FIELD = "vent_suggestion"  # 제안을 넘긴 기록의 field 값 (수락은 vent_start_c 로 남는다)


@dataclass(frozen=True)
class Suggestion:
    suggested_c: float
    direction: str  # lower | raise
    window_days: int
    from_c: float
    to_c: float
    answers: int
    matching: int
    days: int = 0  # 근거가 된 응답이 모인 서로 다른 날 수


def current_start(household, rules) -> float:
    choice = rules.ventilate_choice
    chosen = household.vent_start_c
    if chosen is not None and choice is not None and choice.allowed(chosen):
        return chosen
    return rules.ventilate_indoor_min_c


def _aware(value, now):
    return value if value.tzinfo is not None else value.replace(tzinfo=now.tzinfo)


def _cooling_done_times(db, household, since):
    """'냉방을 켰어요'라고 답한 시각들. 그 뒤 얼마 동안의 '추워요'는 에어컨 때문일 수 있다."""
    return db.scalars(
        select(ActionEvent.created_at)
        .join(RecommendationRow, RecommendationRow.id == ActionEvent.recommendation_id)
        .where(
            ActionEvent.household_id == household.id,
            ActionEvent.mode == household.mode,
            ActionEvent.response == ActionResponse.DONE,
            ActionEvent.created_at >= since,
            or_(
                RecommendationRow.action_code == ActionCode.USE_COOLING,
                RecommendationRow.secondary_action == ActionCode.USE_COOLING,
            ),
        )
    ).all()


def _answers(db, household, since, now, cooling_recent: timedelta):
    """(집 안 온도, 체감, 한국 날짜) 목록. 직접 입력한 온도로 만든 권고에 붙은 체감만.

    냉방 중에 남긴 '추워요'는 뺀다: 그 권고가 냉방 권고(또는 함께 권한 행동이 냉방)였거나,
    조금 전에 '냉방을 켰어요'라고 답한 뒤라면 방 자체가 아니라 에어컨 바람이 이유일 수 있다.
    """
    rows = db.execute(
        select(
            ComfortFeedback.feeling,
            ComfortFeedback.created_at,
            RecommendationRow.indoor_json,
            RecommendationRow.action_code,
            RecommendationRow.secondary_action,
        )
        .join(RecommendationRow, RecommendationRow.id == ComfortFeedback.recommendation_id)
        .where(
            ComfortFeedback.household_id == household.id,
            ComfortFeedback.mode == household.mode,
            ComfortFeedback.created_at >= since,
        )
    ).all()
    cooling_done = [_aware(at, now) for at in _cooling_done_times(db, household, since)]
    out = []
    for feeling, created_at, indoor, action, secondary in rows:
        if not indoor or indoor.get("source") not in ("manual", "display"):
            continue
        temperature = indoor.get("temperature_c")
        if not isinstance(temperature, int | float):
            continue
        at = _aware(created_at, now)
        if feeling == ComfortFeeling.COLD and (
            ActionCode.USE_COOLING in (action, secondary)
            or any(timedelta(0) <= at - done <= cooling_recent for done in cooling_done)
        ):
            continue
        out.append((float(temperature), feeling, at.astimezone(KST).date()))
    return out


def _recently_suggested(db, household, choice, now) -> bool:
    """제안을 넘겼거나 수락한 지 얼마 안 됐는가. 그동안은 새 제안을 만들지 않는다."""
    window = timedelta(days=choice.suggest_cooldown_days)
    dismissed = household.vent_suggestion_dismissed_at
    if dismissed is not None and now - _aware(dismissed, now) < window:
        return True
    accepted = db.scalar(
        select(PreferenceEvent.created_at)
        .where(
            PreferenceEvent.household_id == household.id,
            PreferenceEvent.mode == household.mode,
            PreferenceEvent.field == "vent_start_c",
            PreferenceEvent.source == "suggestion",
        )
        .order_by(PreferenceEvent.created_at.desc())
        .limit(1)
    )
    return accepted is not None and now - _aware(accepted, now) < window


def vent_suggestion(db, household, rules, now: datetime) -> Suggestion | None:
    choice = rules.ventilate_choice
    if choice is None:
        return None
    if _recently_suggested(db, household, choice, now):
        return None
    start = current_start(household, rules)
    answers = _answers(
        db,
        household,
        now - timedelta(days=choice.suggest_window_days),
        now,
        timedelta(minutes=rules.comfort_recent_min),
    )

    def judge(low, high, feelings, direction, target):
        if not choice.min_c <= target <= choice.max_c:
            return None
        inside = [(f, day) for t, f, day in answers if low <= t < high]
        matching = sum(1 for f, _ in inside if f in feelings)
        days = len({day for _, day in inside})
        if len(inside) < choice.suggest_min_answers or days < choice.suggest_min_days:
            return None
        if matching / len(inside) < choice.suggest_share:
            return None
        return Suggestion(
            target, direction, choice.suggest_window_days, low, high, len(inside), matching, days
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


def suggestion_stats(db, mode) -> dict:
    """제안 수락률 (D-064). 대부분 넘긴다면 제안 조건이 아직 느슨하다는 뜻이다."""
    accepted = dismissed = 0
    for field, source in db.execute(
        select(PreferenceEvent.field, PreferenceEvent.source).where(PreferenceEvent.mode == mode)
    ):
        if field == "vent_start_c" and source == "suggestion":
            accepted += 1
        elif field == SUGGESTION_FIELD:
            dismissed += 1
    total = accepted + dismissed
    return {
        "accepted": accepted,
        "dismissed": dismissed,
        "acceptance_rate": round(accepted / total, 2) if total else None,
    }
