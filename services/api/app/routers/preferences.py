"""가구별 알림·환기 설정 (D-052)."""

from dataclasses import asdict
from uuid import uuid4

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app import notify, preferences
from app.db.models import Household, PreferenceEvent
from app.domain.api import (
    ErrorResponse,
    NotifyPrefsOut,
    OutfitPushOut,
    PreferencesOut,
    PreferencesPatch,
    QuietPrefsOut,
    VentStartPrefsOut,
    VentSuggestionOut,
)
from app.routers.deps import current_household, fail, get_db

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)
AUTH = {401: {"model": ErrorResponse}}

router = APIRouter(prefix="/api/v1", tags=["preferences"])

FIELDS = (
    "notify_recommendation",
    "notify_living",
    "notify_outfit",
    "quiet_enabled",
    "quiet_start",
    "quiet_end",
)
# null 로 보내면 기본값으로 되돌리는 항목. 켜고 끄는 항목은 true/false 만 받는다.
RESETTABLE = ("quiet_start", "quiet_end", "vent_start_c")


def _check_quiet(household, values: dict, config) -> None:
    """D-078: 바뀐 뒤의 방해 금지 시간이 켜져 있는데 시작과 끝이 같으면 받지 않는다.

    시작=끝은 길이 0인 구간이라 실제로는 알림을 막지 않는다(notify.in_quiet).
    화면에는 켜져 있다고 보이는데 알림이 오는 일을 막는다. 방해 금지를 원하지 않으면 끄면 된다.
    """
    enabled = values.get("quiet_enabled", household.quiet_enabled)
    if enabled is False:
        return
    default_start = config.quiet_start.strftime("%H:%M")
    default_end = config.quiet_end.strftime("%H:%M")
    start = values["quiet_start"] if "quiet_start" in values else household.quiet_start
    end = values["quiet_end"] if "quiet_end" in values else household.quiet_end
    if (start or default_start) == (end or default_end):
        fail(
            422,
            "방해 금지 시간의 시작과 끝을 다르게 정해 주세요. "
            "알림을 계속 받으려면 방해 금지 시간을 꺼 주세요.",
        )


def quiet_window(household, config) -> tuple[bool, str, str]:
    """가구에 실제로 적용되는 방해 금지 시간: (켜짐, 시작 "HH:MM", 끝 "HH:MM")."""
    prefs = notify.household_prefs(household)
    start = prefs.quiet_start or config.quiet_start
    end = prefs.quiet_end or config.quiet_end
    return prefs.quiet_enabled, start.strftime("%H:%M"), end.strftime("%H:%M")


def preferences_out(db, household, state, now) -> PreferencesOut:
    config = state.notify_config
    rules = state.rules
    prefs = notify.household_prefs(household)
    start = prefs.quiet_start or config.quiet_start
    end = prefs.quiet_end or config.quiet_end
    choice = rules.ventilate_choice
    vent = None
    if choice is not None:
        value = preferences.current_start(household, rules)
        suggestion = preferences.vent_suggestion(db, household, rules, now)
        vent = VentStartPrefsOut(
            value_c=value,
            recommended_c=rules.ventilate_indoor_min_c,
            is_default=household.vent_start_c is None,
            min_c=choice.min_c,
            max_c=choice.max_c,
            step_c=choice.step_c,
            suggestion=VentSuggestionOut(**asdict(suggestion)) if suggestion else None,
        )
    outfit_push = config.outfit_push
    return PreferencesOut(
        notify=NotifyPrefsOut(
            recommendation=prefs.recommendation, living=prefs.living, outfit=prefs.outfit
        ),
        outfit_push=OutfitPushOut(
            window_start=outfit_push.window_start.strftime("%H:%M"),
            window_end=outfit_push.window_end.strftime("%H:%M"),
        )
        if outfit_push is not None and outfit_push.enabled
        else None,
        quiet=QuietPrefsOut(
            enabled=prefs.quiet_enabled,
            start=start.strftime("%H:%M"),
            end=end.strftime("%H:%M"),
            is_default=prefs.quiet_start is None and prefs.quiet_end is None,
            default_start=config.quiet_start.strftime("%H:%M"),
            default_end=config.quiet_end.strftime("%H:%M"),
        ),
        vent_start=vent,
    )


@router.get("/preferences", response_model=PreferencesOut, responses=AUTH)
def get_preferences(request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP):
    state = request.app.state
    return preferences_out(db, db.get(Household, household.id), state, state.now())


@router.patch(
    "/preferences",
    response_model=PreferencesOut,
    responses={**AUTH, 409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def patch_preferences(
    body: PreferencesPatch,
    request: Request,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    state = request.app.state
    now = state.now()
    rules = state.rules
    household = db.get(Household, household.id)
    values = body.model_dump(exclude_unset=True)
    accept = values.pop("accept_suggestion", False)
    if any(v is None for k, v in values.items() if k not in RESETTABLE):
        fail(422, "켜고 끄는 항목은 true 또는 false 로 보내 주세요.")
    basis = None
    if "vent_start_c" in values:
        choice = rules.ventilate_choice
        target = values["vent_start_c"]
        if choice is None:
            fail(422, "환기 시작 온도는 지금 바꿀 수 없어요.")
        if target is not None and not choice.allowed(target):
            fail(
                422,
                f"환기 시작 온도는 {choice.min_c:g}~{choice.max_c:g}℃ 사이에서 "
                f"{choice.step_c:g}℃ 단위로 고를 수 있어요.",
            )
        if accept:
            suggestion = preferences.vent_suggestion(db, household, rules, now)
            if suggestion is None or suggestion.suggested_c != target:
                fail(409, "제안이 바뀌었어요. 다시 확인해 주세요.")
            basis = asdict(suggestion)
    elif accept:
        fail(422, "제안을 수락하려면 vent_start_c 를 함께 보내 주세요.")
    outfit_push = state.notify_config.outfit_push
    if values.get("notify_outfit") and not (outfit_push and outfit_push.enabled):
        fail(422, "옷차림 알림은 지금 켤 수 없어요.")
    _check_quiet(household, values, state.notify_config)
    changed = False
    for field, new in values.items():
        old = getattr(household, field)
        if old == new:
            continue
        setattr(household, field, new)
        changed = True
        db.add(
            PreferenceEvent(
                id=str(uuid4()),
                household_id=household.id,
                mode=household.mode,
                field=field,
                old_value=None if old is None else str(old),
                new_value=None if new is None else str(new),
                source="suggestion" if field == "vent_start_c" and accept else "user",
                basis_json=basis if field == "vent_start_c" else None,
                created_at=now,
            )
        )
    if changed:
        # 설정이 바뀌면 이미 만든 권고를 다시 쓰지 않는다(환기 시작 온도가 판단을 바꾼다).
        household.updated_at = now
        db.commit()
    return preferences_out(db, household, state, now)


@router.post(
    "/preferences/vent-suggestion/dismiss",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=AUTH,
)
def dismiss_vent_suggestion(
    request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP
):
    """'지금 그대로 둘게요'. 일정 기간 같은 제안을 다시 보이지 않는다."""
    state = request.app.state
    now = state.now()
    household = db.get(Household, household.id)
    # D-064: 넘긴 제안도 근거와 함께 남긴다(수락률을 보기 위해서다).
    suggestion = preferences.vent_suggestion(db, household, state.rules, now)
    if suggestion is not None:
        db.add(
            PreferenceEvent(
                id=str(uuid4()),
                household_id=household.id,
                mode=household.mode,
                field=preferences.SUGGESTION_FIELD,
                old_value=None,
                new_value="dismissed",
                source="user",
                basis_json=asdict(suggestion),
                created_at=now,
            )
        )
    household.vent_suggestion_dismissed_at = now
    db.commit()
