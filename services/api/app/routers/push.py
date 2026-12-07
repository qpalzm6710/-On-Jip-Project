"""Web Push: 구독 관리와, 외부 스케줄러가 부르는 알림 tick (DECISIONS D-031).

- 구독 API는 가구 세션이 있어야 한다. 구독 주소(endpoint)는 그 자체가 전송 권한이므로
  응답·로그에 싣지 않는다.
- tick은 브라우저가 부르는 API가 아니다. `X-Tick-Secret` 헤더가 `TICK_SECRET`과 같아야 하고,
  팀 접근 게이트(쿠키)는 거치지 않는다(app.routers.access).
"""

import hmac
import json
import logging
import time
from collections import Counter
from datetime import timedelta
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app import notify, outfit, timeline
from app.db.models import (
    ActionEvent,
    ComfortFeedback,
    Household,
    IndoorObservation,
    LivingCardEvent,
    NotificationEvent,
    PushSubscription,
    RecommendationRow,
)
from app.domain.api import (
    ErrorResponse,
    PushConfigOut,
    PushSubscriptionIn,
    PushSubscriptionOut,
    PushTestOut,
    PushUnsubscribeIn,
)
from app.domain.enums import EnvKey, Mode, Outcome, Quality
from app.routers.access import TICK_PATH
from app.routers.deps import current_household, fail, get_db, utc
from app.routers.home import (
    has_response,
    living_cards_for,
    measure_suggested,
    resolve_recommendation,
)
from app.routers.preferences import quiet_window
from app.settings import push_enabled

DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)
TICK_HEADER = "X-Tick-Secret"

log = logging.getLogger("onjip.push")
router = APIRouter(prefix="/api/v1", tags=["push"])
AUTH = {401: {"model": ErrorResponse}}
UNAVAILABLE = {503: {"model": ErrorResponse}}


def _count(db, household):
    return db.scalar(
        select(func.count())
        .select_from(PushSubscription)
        .where(
            PushSubscription.household_id == household.id,
            PushSubscription.mode == household.mode,
        )
    )


def _require_push(request):
    if not push_enabled(request.app.state.settings):
        fail(503, "알림 기능이 아직 준비되지 않았어요.")


@router.get("/push/config", response_model=PushConfigOut, responses=AUTH)
def push_config(request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP):
    settings = request.app.state.settings
    config = request.app.state.notify_config
    enabled = push_enabled(settings)
    quiet_on, quiet_start, quiet_end = quiet_window(db.get(Household, household.id), config)
    return PushConfigOut(
        enabled=enabled,
        public_key=settings.vapid_public_key if enabled else None,
        subscription_count=_count(db, household),
        daily_cap=config.daily_cap,
        quiet_enabled=quiet_on,
        quiet_start=quiet_start,
        quiet_end=quiet_end,
    )


@router.post(
    "/push/subscriptions",
    response_model=PushSubscriptionOut,
    status_code=201,
    responses={**AUTH, **UNAVAILABLE, 422: {"model": ErrorResponse}},
)
def subscribe(
    body: PushSubscriptionIn,
    request: Request,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    _require_push(request)
    state = request.app.state
    config = state.notify_config
    if not config.is_allowed_endpoint(body.endpoint):
        fail(422, "이 브라우저의 알림 주소는 사용할 수 없어요.")
    row = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    if row is None:
        row = PushSubscription(id=str(uuid4()), endpoint=body.endpoint, created_at=state.now())
        db.add(row)
    # 같은 브라우저가 다시 등록하면(가구를 새로 만든 경우 포함) 그 브라우저의 구독을 옮긴다.
    row.household_id = household.id
    row.mode = household.mode
    row.p256dh = body.keys.p256dh
    row.auth = body.keys.auth
    db.flush()
    # 기기 수 상한을 넘으면 가장 오래된 구독부터 지운다(쓰지 않는 예전 기기일 가능성이 높다).
    extra = db.scalars(
        select(PushSubscription)
        .where(
            PushSubscription.household_id == household.id,
            PushSubscription.mode == household.mode,
            PushSubscription.id != row.id,
        )
        .order_by(PushSubscription.created_at.desc(), PushSubscription.id.desc())
        .offset(config.max_subscriptions_per_household - 1)
    ).all()
    for old in extra:
        db.delete(old)
    db.commit()
    return PushSubscriptionOut(subscribed=True, subscription_count=_count(db, household))


OPENED_KIND = "opened"
OPENED_MIN_GAP = timedelta(minutes=1)  # 같은 알림을 여러 번 눌러도 한 번만 남긴다


@router.post("/push/opened", status_code=204, responses=AUTH)
def notification_opened(
    request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP
):
    """D-062: 알림을 눌러 앱을 열었다. '반응'으로 센다(반응 없을 때 알림 줄이기, D-056).

    서비스 워커가 알림 본문을 눌렀을 때 부른다. 어떤 알림이었는지는 받지 않는다(시각만 남긴다).
    """
    now = request.app.state.now()
    last = _latest_event(db, household, OPENED_KIND)
    if last is None or now - utc(last.created_at) >= OPENED_MIN_GAP:
        db.add(
            NotificationEvent(
                id=str(uuid4()),
                household_id=household.id,
                mode=household.mode,
                recommendation_id=None,
                action_code="OPENED",
                kind=OPENED_KIND,
                reason="opened",
                delivered=0,
                notify_version=request.app.state.notify_config.notify_version,
                created_at=now,
            )
        )
        db.commit()


@router.post("/push/unsubscribe", response_model=PushSubscriptionOut, responses=AUTH)
def unsubscribe(
    body: PushUnsubscribeIn,
    household: Household = HOUSEHOLD_DEP,
    db: Session = DB_DEP,
):
    # 내 가구의 구독만 지운다. 없는 주소여도 결과는 같다(주소 존재 여부를 알려 주지 않는다).
    db.execute(
        delete(PushSubscription).where(
            PushSubscription.endpoint == body.endpoint,
            PushSubscription.household_id == household.id,
            PushSubscription.mode == household.mode,
        )
    )
    db.commit()
    return PushSubscriptionOut(subscribed=False, subscription_count=_count(db, household))


async def _deliver(state, db, household, payload):
    """가구의 모든 기기로 보낸다. 없어진 구독은 지운다. 성공한 기기 수를 돌려준다."""
    subscriptions = db.scalars(
        select(PushSubscription).where(
            PushSubscription.household_id == household.id,
            PushSubscription.mode == household.mode,
        )
    ).all()
    delivered = 0
    for subscription in subscriptions:
        result = await run_in_threadpool(state.push_sender, subscription, payload)
        if result.ok:
            delivered += 1
        elif result.gone:
            db.delete(subscription)
    return delivered


@router.post("/push/test", response_model=PushTestOut, responses={**AUTH, **UNAVAILABLE})
async def send_test(request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP):
    """내 기기로 시험 알림을 보낸다. 권고 내용은 싣지 않는다."""
    _require_push(request)
    state = request.app.state
    payload = notify.build_test_payload(demo=state.settings.app_mode == Mode.DEMO)
    delivered = await _deliver(state, db, household, payload)
    db.commit()
    return PushTestOut(delivered=delivered)


# 권고 알림의 기준점이 되는 기록 종류. 생활 카드 알림("living")은 빠진다 (D-039).
RECOMMENDATION_KINDS = ("sent", "safety", "silent")


def _latest_event(db, household, *kinds):
    query = select(NotificationEvent).where(
        NotificationEvent.household_id == household.id,
        NotificationEvent.mode == household.mode,
    )
    if kinds:
        query = query.where(NotificationEvent.kind.in_(kinds))
    return db.scalar(
        query.order_by(NotificationEvent.created_at.desc(), NotificationEvent.id.desc()).limit(1)
    )


GENERAL_KINDS = ("sent", "living", "preview", "measure")
# F-013 (D-080): 옷차림 알림.
# 하루 상한에는 함께 세지만 '반응 없을 때 줄이기'(D-056)에는 넣지 않는다.
OUTFIT_KIND = "outfit"


def _ignored_streak(db, household):
    """(마지막 반응 뒤로 보낸 일반 알림 수, 가장 최근 일반 알림 시각) (D-056)."""

    def latest(model, column):
        return db.scalar(
            select(func.max(column)).where(
                model.household_id == household.id, model.mode == household.mode
            )
        )

    responses = [
        latest(ActionEvent, ActionEvent.created_at),
        latest(ComfortFeedback, ComfortFeedback.created_at),
        latest(IndoorObservation, IndoorObservation.entered_at),
        latest(LivingCardEvent, LivingCardEvent.created_at),
        # D-062: 알림을 눌러 앱을 연 것도 반응이다.
        db.scalar(
            select(func.max(NotificationEvent.created_at)).where(
                NotificationEvent.household_id == household.id,
                NotificationEvent.mode == household.mode,
                NotificationEvent.kind == OPENED_KIND,
            )
        ),
    ]
    last_response = max((utc(r) for r in responses if r is not None), default=None)
    query = select(NotificationEvent.created_at).where(
        NotificationEvent.household_id == household.id,
        NotificationEvent.mode == household.mode,
        NotificationEvent.kind.in_(GENERAL_KINDS),
    )
    if last_response is not None:
        query = query.where(NotificationEvent.created_at > last_response)
    sent = [utc(at) for at in db.scalars(query).all()]
    return len(sent), max(sent, default=None)


def _felt_today(db, household, now) -> bool:
    return bool(
        db.scalar(
            select(func.count())
            .select_from(ComfortFeedback)
            .where(
                ComfortFeedback.household_id == household.id,
                ComfortFeedback.mode == household.mode,
                ComfortFeedback.created_at >= notify.kst_day_start(now),
            )
        )
    )


def _was_safety(db, event, config) -> bool:
    """기준점이 된 권고가 안전 단계였는가(D-095).

    안전 알림으로 보낸 행이면 그렇다. 보내지 않고 기준점만 옮긴 행(처음 봄, 이미 답함)은
    그 행이 가리키는 권고의 사유 코드로 본다. 권고를 저장하지 않은 행은 알 수 없으므로
    아니라고 본다(가구가 앱에서 그 권고를 본 적이 없다).
    """
    if event is None:
        return False
    if event.kind == "safety":
        return True
    if event.recommendation_id is None:
        return False
    codes = db.scalar(
        select(RecommendationRow.reason_codes).where(
            RecommendationRow.id == event.recommendation_id
        )
    )
    return any(code in config.safety_reason_codes for code in codes or ())


async def _check_household(state, db, household, now):
    """한 가구를 살펴 필요하면 알린다. 결과 사유(집계용 문자열)를 돌려준다."""
    config = state.notify_config
    resolved = await resolve_recommendation(state, db, household, now, persist=False)
    recommendation = resolved.recommendation
    # 생활 카드 알림(kind="living")은 권고의 기준점이 아니다 (D-039).
    baseline = _latest_event(db, household, *RECOMMENDATION_KINDS)
    last_safety = _latest_event(db, household, "safety")
    sent_today = db.scalar(
        select(func.count())
        .select_from(NotificationEvent)
        .where(
            NotificationEvent.household_id == household.id,
            NotificationEvent.mode == household.mode,
            NotificationEvent.kind.in_(GENERAL_KINDS),
            NotificationEvent.created_at >= notify.kst_day_start(now),
        )
    )
    outfit_today = db.scalar(
        select(func.count())
        .select_from(NotificationEvent)
        .where(
            NotificationEvent.household_id == household.id,
            NotificationEvent.mode == household.mode,
            NotificationEvent.kind == OUTFIT_KIND,
            NotificationEvent.created_at >= notify.kst_day_start(now),
        )
    )
    # D-056: 반응 없이 쌓인 일반 알림 수에 따라 상한을 낮추거나 잠시 쉰다.
    ignored, last_general_at = _ignored_streak(db, household)
    backoff = config.backoff
    hold = bool(backoff and backoff.hold(ignored, last_general_at, now))
    full_cap = config.daily_cap
    if backoff is not None:
        config = config.model_copy(
            update={"daily_cap": backoff.daily_cap(ignored, config.daily_cap)}
        )
    # F-013: 옷차림 알림도 하루 상한에 센다. 다만 반응이 없어 상한이 줄어든 동안에는 세지 않는다.
    # 줄어든 상한(하루 1건)을 아침 옷차림 알림이 차지하면 그날의 권고 알림이 막히기 때문이다.
    sent_total = sent_today + outfit_today
    if config.daily_cap == full_cap:
        sent_today = sent_total
    # D-062: 지금 행동과 같은 행동을 마지막으로 알린 시각 (되풀이 알림 간격).
    last_same = db.scalar(
        select(func.max(NotificationEvent.created_at)).where(
            NotificationEvent.household_id == household.id,
            NotificationEvent.mode == household.mode,
            NotificationEvent.kind == "sent",
            NotificationEvent.action_code == recommendation.action_code,
        )
    )
    decision = notify.decide(
        recommendation=recommendation,
        baseline_action=baseline.action_code if baseline else None,
        answered=bool(resolved.persisted and db.scalar(select(has_response(recommendation.id)))),
        sent_today=sent_today,
        last_safety_sent_at=utc(last_safety.created_at) if last_safety else None,
        last_safety_action=last_safety.action_code if last_safety else None,
        now=now,
        config=config,
        prefs=notify.household_prefs(household),
        backoff_hold=hold,
        last_same_action_sent_at=utc(last_same) if last_same else None,
        baseline_safety=_was_safety(db, baseline, config),
    )
    delivered = 0
    recommendation_id = recommendation.id if resolved.persisted else None
    if decision.send:
        # 알리는 권고는 가구에 전달된 권고이므로 이때 저장한다(기록·응답의 대상이 된다).
        if not resolved.persisted:
            resolved = await resolve_recommendation(state, db, household, now)
            recommendation = resolved.recommendation
            recommendation_id = recommendation.id
        payload = notify.build_payload(
            recommendation,
            demo=state.settings.app_mode == Mode.DEMO,
            # D-056: 오늘 체감을 남기지 않은 가구에만, 안전 알림이 아닐 때 답 버튼을 붙인다.
            ask_feeling=config.feedback_actions
            and not decision.safety
            and not _felt_today(db, household, now),
        )
        delivered = await _deliver(state, db, household, payload)
        if delivered == 0:
            # 기준점을 옮기지 않는다. 다음 tick에서 여전히 달라져 있으면 다시 시도한다.
            return "send_failed"
    if decision.rebase:
        created_at = now
        # 가장 최근 행이 기준점이다. 같은 시각이면 순서가 흔들리므로 1마이크로초 뒤로 둔다.
        if baseline is not None and utc(baseline.created_at) >= created_at:
            created_at = utc(baseline.created_at) + timedelta(microseconds=1)
        db.add(
            NotificationEvent(
                id=str(uuid4()),
                household_id=household.id,
                mode=household.mode,
                recommendation_id=recommendation_id,
                action_code=recommendation.action_code,
                kind=("safety" if decision.safety else "sent") if decision.send else "silent",
                reason=decision.reason,
                delivered=delivered,
                notify_version=config.notify_version,
                created_at=created_at,
            )
        )
    if not decision.send:
        # 반응 없을 때 쉬는 중(hold)에도 옷차림 알림은 살핀다(가구가 따로 켠 알림이다).
        outfit_reason = await _check_outfit(
            state, db, household, resolved, now, sent_total, bool(outfit_today)
        )
        if outfit_reason is not None:
            return outfit_reason
    if not decision.send and hold:
        return decision.reason if decision.reason != "same_action" else "backoff"
    if not decision.send:
        preview_reason = await _check_preview(
            state, db, household, resolved, now, sent_today, config
        )
        if preview_reason is not None:
            return preview_reason
        measure_reason = await _check_measure(
            state, db, household, resolved, now, sent_today, config
        )
        if measure_reason is not None:
            return measure_reason
        living_reason = await _check_living(state, db, household, resolved, now, sent_today, config)
        if living_reason is not None:
            return living_reason
    return decision.reason


async def _check_preview(state, db, household, resolved, now, sent_today, config):
    """D-054: 저녁 예고 알림. 보냈거나 막힌 사유가 있으면 그 사유, 해당 없으면 None."""
    rules = state.rules
    prefs = notify.household_prefs(household)
    sent_preview_today = bool(
        db.scalar(
            select(func.count())
            .select_from(NotificationEvent)
            .where(
                NotificationEvent.household_id == household.id,
                NotificationEvent.mode == household.mode,
                NotificationEvent.kind == "preview",
                NotificationEvent.created_at >= notify.kst_day_start(now),
            )
        )
    )
    blocked = notify.decide_preview(
        now=now,
        config=config,
        prefs=prefs,
        sent_today=sent_today,
        sent_preview_today=sent_preview_today,
    )
    if blocked == "off":
        return None
    # 홈의 '이어서 할 행동'(D-090)과 같은 함수로 찾는다.
    preview = timeline.ventilation_preview(
        recommendation=resolved.recommendation,
        snapshot=resolved.snapshot,
        indoor=resolved.indoor,
        comfort=resolved.comfort,
        rules=rules,
        safety_reason_codes=config.safety_reason_codes,
        vent_start_c=household.vent_start_c,
        now=now,
    )
    if preview is None:
        return None
    if blocked is not None:
        return blocked
    payload = notify.build_preview_payload(preview, demo=state.settings.app_mode == Mode.DEMO)
    delivered = await _deliver(state, db, household, payload)
    if delivered == 0:
        return "preview_send_failed"
    db.add(
        NotificationEvent(
            id=str(uuid4()),
            household_id=household.id,
            mode=household.mode,
            recommendation_id=None,
            action_code=notify.PREVIEW_ACTION,
            kind="preview",
            reason="preview",
            delivered=delivered,
            notify_version=config.notify_version,
            created_at=now,
        )
    )
    return "preview"


async def _check_measure(state, db, household, resolved, now, sent_today, config):
    """D-063: 온도 재기 요청 알림. 보냈거나 막힌 사유가 있으면 그 사유, 해당 없으면 None."""

    def count_today(model, column, *extra):
        return db.scalar(
            select(func.count())
            .select_from(model)
            .where(
                model.household_id == household.id,
                model.mode == household.mode,
                column >= notify.kst_day_start(now),
                *extra,
            )
        )

    blocked = notify.decide_measure(
        now=now,
        config=config,
        prefs=notify.household_prefs(household),
        sent_today=sent_today,
        sent_measure_today=bool(
            count_today(
                NotificationEvent, NotificationEvent.created_at, NotificationEvent.kind == "measure"
            )
        ),
    )
    if blocked == "off":
        return None
    recommendation = resolved.recommendation
    if any(code in config.safety_reason_codes for code in recommendation.reason_codes):
        return None
    if not measure_suggested(state, resolved, now):
        return None
    # 오늘 이미 온도를 넣은 가구에는 다시 묻지 않는다.
    if count_today(IndoorObservation, IndoorObservation.entered_at):
        return None
    if blocked is not None:
        return blocked
    payload = notify.build_measure_payload(demo=state.settings.app_mode == Mode.DEMO)
    delivered = await _deliver(state, db, household, payload)
    if delivered == 0:
        return "measure_send_failed"
    db.add(
        NotificationEvent(
            id=str(uuid4()),
            household_id=household.id,
            mode=household.mode,
            recommendation_id=None,
            action_code=notify.MEASURE_ACTION,
            kind="measure",
            reason="measure",
            delivered=delivered,
            notify_version=config.notify_version,
            created_at=now,
        )
    )
    return "measure"


def _outfit_line(state, snapshot):
    """지금 스냅샷으로 만든 옷차림 한 문장. 예보가 없거나 오래됐으면 None(보내지 않는다)."""
    forecast = snapshot.forecast
    if forecast is None or forecast.quality != Quality.VALID:
        return None

    def current(key):
        value = snapshot.values.get(key)
        return value.value if value is not None and value.quality == Quality.VALID else None

    config = state.outfit_config
    advice = outfit.advise(
        now_temp_c=current(EnvKey.TEMP_C),
        now_wind_ms=current(EnvKey.WIND_MS),
        now_pty=current(EnvKey.PTY),
        hours=forecast.hours,
        config=config,
    )
    return None if advice is None else outfit.line(advice, config)


async def _check_outfit(state, db, household, resolved, now, sent_today, sent_outfit_today):
    """F-013: 아침 옷차림 알림. 보냈거나 보내지 못했으면 그 사유, 해당 없으면 None.

    sent_today 는 오늘 보낸 일반 알림(옷차림 포함) 수이고, 줄어들지 않은 하루 상한과 견준다.
    """
    config = state.notify_config  # 반응 없을 때 줄인 상한이 아니라 원래 상한을 쓴다
    recommendation = resolved.recommendation
    safety_today = any(
        code in config.safety_reason_codes for code in recommendation.reason_codes
    ) or bool(
        db.scalar(
            select(func.count())
            .select_from(NotificationEvent)
            .where(
                NotificationEvent.household_id == household.id,
                NotificationEvent.mode == household.mode,
                NotificationEvent.kind == "safety",
                NotificationEvent.created_at >= notify.kst_day_start(now),
            )
        )
    )
    blocked = notify.decide_outfit(
        now=now,
        config=config,
        prefs=notify.household_prefs(household),
        sent_today=sent_today,
        sent_outfit_today=sent_outfit_today,
        safety_today=safety_today,
    )
    if blocked is not None:
        return None  # 다른 알림(예고·온도 재기)의 판단을 가리지 않는다
    body = _outfit_line(state, resolved.snapshot)
    if body is None:
        return None
    payload = notify.build_outfit_payload(body, demo=state.settings.app_mode == Mode.DEMO)
    delivered = await _deliver(state, db, household, payload)
    if delivered == 0:
        return "outfit_send_failed"
    db.add(
        NotificationEvent(
            id=str(uuid4()),
            household_id=household.id,
            mode=household.mode,
            recommendation_id=None,
            action_code=notify.OUTFIT_ACTION,
            kind=OUTFIT_KIND,
            reason="outfit",
            delivered=delivered,
            notify_version=config.notify_version,
            created_at=now,
        )
    )
    return "outfit"


async def _check_living(state, db, household, resolved, now, sent_today, config):
    """D-039: 권고 알림을 보내지 않은 tick 에서 생활 카드 하나를 알린다. 알릴 것이 없으면 None."""
    if not config.living_push_cards:
        return None
    cards = living_cards_for(state, resolved, now)
    if not cards:
        return None
    pushed_today = set(
        db.scalars(
            select(NotificationEvent.action_code).where(
                NotificationEvent.household_id == household.id,
                NotificationEvent.mode == household.mode,
                NotificationEvent.kind == "living",
                NotificationEvent.created_at >= notify.kst_day_start(now),
            )
        ).all()
    )
    card, reason = notify.pick_living_card(
        cards=cards,
        pushed_today=pushed_today,
        sent_today=sent_today,
        now=now,
        config=config,
        prefs=notify.household_prefs(household),
    )
    if card is None:
        return reason
    payload = notify.build_living_payload(card, demo=state.settings.app_mode == Mode.DEMO)
    delivered = await _deliver(state, db, household, payload)
    if delivered == 0:
        return "living_send_failed"
    db.add(
        NotificationEvent(
            id=str(uuid4()),
            household_id=household.id,
            mode=household.mode,
            recommendation_id=None,
            action_code=card.code,
            kind="living",
            reason="living",
            delivered=delivered,
            notify_version=config.notify_version,
            created_at=now,
        )
    )
    return "living"


# 기록의 reason. 고정 시각 설정(DEMO_NOW)과는 다른 것이다.
DEMO_INSTANT_REASON = "demo_instant"


async def notify_demo_now(state, db, household, now) -> dict:
    """D-094 시연 전용: 지금 화면에 나온 안내를 tick 을 기다리지 않고 바로 알린다.

    발표장에서 장면을 바꾼 사람이 몇 초 안에 알림을 받게 하려는 것이다. 본인이 방금 고른 장면의
    알림이므로, tick 의 발송 기준 가운데 시간이 지나야 풀리는 것은 적용하지 않는다
    (첫 tick 은 기준점만 잡기, 방해 금지 시간, 하루 상한, 되풀이 간격, 반응 없을 때 줄이기).
    그대로 두는 것:
      · 알릴 수 있는 행동(notify_actions)의 권고만 알린다. 문구는 tick 과 같은 함수로 만든다.
      · 권고가 알릴 행동이 아니고 추정으로 집 안이 더울 수 있으면 '온도 재기 요청'을 알린다(D-063).
      · 가구가 행동 권고 알림을 껐으면 안전 알림 말고는 보내지 않는다(D-052).
      · 같은 안내는 한 번만 보낸다.
    보낸 알림은 tick 과 같은 기록으로 남겨 기준점을 옮긴다.
    다음 tick 이 같은 안내를 또 보내지 않는다.
    기기에 전달하지 못했어도(알림을 켜지 않은 기기) 문구는 돌려준다.
    화면이 그 문구를 '알림 미리보기'로 쓴다.

    demo 라우터에서만 부른다(main.py 가 demo 모드에서만 붙인다). live 에는 이 길이 없다.
    """
    config = state.notify_config
    demo = state.settings.app_mode == Mode.DEMO
    resolved = await resolve_recommendation(state, db, household, now)
    recommendation = resolved.recommendation
    safety = any(code in config.safety_reason_codes for code in recommendation.reason_codes)
    actionable = (
        recommendation.outcome == Outcome.ADVICE
        and recommendation.action_code in config.notify_actions
    )
    if actionable:
        kind = "safety" if safety else "sent"
        action_code, recommendation_id = recommendation.action_code, recommendation.id
        payload = notify.build_payload(
            recommendation,
            demo=demo,
            ask_feeling=config.feedback_actions
            and not safety
            and not _felt_today(db, household, now),
        )
    elif measure_suggested(state, resolved, now):
        # 화면에 나온 권고(온도 확인)에 묶어 기록한다. 같은 장면에서 두 번 보내지 않기 위해서다.
        kind, action_code, recommendation_id = "measure", notify.MEASURE_ACTION, recommendation.id
        payload = notify.build_measure_payload(demo=demo)
    else:
        return {"kind": "none"}
    text = json.loads(payload)
    out = {
        "kind": "recommendation" if kind == "sent" else kind,
        "title": text["title"],
        "body": text["body"],
    }
    # 시각이 아니라 권고로 가린다. 시연 시각을 고정한 서버(DEMO_NOW)에서도 같게 움직인다.
    already = db.scalar(
        select(NotificationEvent.id)
        .where(
            NotificationEvent.household_id == household.id,
            NotificationEvent.mode == household.mode,
            NotificationEvent.recommendation_id == recommendation_id,
            NotificationEvent.kind == kind,
        )
        .limit(1)
    )
    if already:
        return {**out, "already_sent": True}
    if kind != "safety" and not notify.household_prefs(household).recommendation:
        return out
    if not push_enabled(state.settings):
        return out
    delivered = await _deliver(state, db, household, payload)
    if delivered:
        created_at = now
        # 가장 최근 행이 tick 의 기준점이다. 같은 시각이면 순서가 흔들리므로 1마이크로초 뒤로 둔다.
        baseline = _latest_event(db, household, *RECOMMENDATION_KINDS)
        if baseline is not None and utc(baseline.created_at) >= created_at:
            created_at = utc(baseline.created_at) + timedelta(microseconds=1)
        db.add(
            NotificationEvent(
                id=str(uuid4()),
                household_id=household.id,
                mode=household.mode,
                recommendation_id=recommendation_id,
                action_code=action_code,
                kind=kind,
                reason=DEMO_INSTANT_REASON,
                delivered=delivered,
                notify_version=config.notify_version,
                created_at=created_at,
            )
        )
    db.commit()  # 전달하면서 지운 '없어진 구독'도 함께 반영한다
    return {**out, "delivered": delivered}


async def run_tick(state, now):
    """알림을 켠 가구를 오래 안 본 순서로 살핀다. 시간 예산을 넘기면 나머지는 다음으로 미룬다."""
    config = state.notify_config
    mode = state.settings.app_mode
    deadline = time.monotonic() + config.tick_budget_s
    outcomes = Counter()
    checked = remaining = 0
    with state.session_factory() as db:
        oldest = func.min(PushSubscription.checked_at)
        household_ids = db.scalars(
            select(PushSubscription.household_id)
            .where(PushSubscription.mode == mode)
            .group_by(PushSubscription.household_id)
            .order_by(oldest.asc().nulls_first(), PushSubscription.household_id)
        ).all()
        for household_id in household_ids:
            if time.monotonic() >= deadline:
                remaining += 1
                continue
            household = db.get(Household, household_id)
            if household is None or household.mode != mode:
                continue
            try:
                outcome = await _check_household(state, db, household, now)
                db.execute(
                    update(PushSubscription)
                    .where(PushSubscription.household_id == household_id)
                    .values(checked_at=now)
                )
                db.commit()
            except Exception as exc:  # 한 가구의 실패가 다른 가구의 알림을 막지 않게 한다
                db.rollback()
                log.error("tick failed for one household type=%s", type(exc).__name__)
                outcome = "error"
            checked += 1
            outcomes[outcome] += 1
    sent = sum(
        outcomes[k] for k in ("transition", "safety", "living", "preview", "measure", "outfit")
    )
    return {
        "checked": checked,
        "sent": sent,
        "remaining": remaining,
        "outcomes": dict(sorted(outcomes.items())),
        "notify_version": config.notify_version,
    }


def _tick_allowed(request: Request) -> bool:
    """tick 을 부를 자격: `X-Tick-Secret` 또는 `Authorization: Bearer` 값이 TICK_SECRET 과 같다.

    Bearer 는 Vercel cron 용이다(D-087). Vercel 은 프로젝트의 CRON_SECRET 값을 이 헤더로 보내므로,
    CRON_SECRET 을 TICK_SECRET 과 같은 값으로 넣으면 된다.
    비밀값이 없으면 tick 은 닫혀 있다. 있는지 없는지를 응답으로 구분해 주지 않는다.
    """
    secret = request.app.state.settings.tick_secret
    if secret is None or not secret.get_secret_value():
        return False
    expected = secret.get_secret_value().encode()
    bearer = request.headers.get("Authorization", "")
    given = [
        request.headers.get(TICK_HEADER, ""),
        bearer.removeprefix("Bearer ") if bearer.startswith("Bearer ") else "",
    ]
    return any(value and hmac.compare_digest(value.encode(), expected) for value in given)


# POST 는 외부 스케줄러(GitHub Actions)가, GET 은 Vercel cron 이 부른다(cron 은 GET 만 보낸다).
@router.api_route(
    TICK_PATH.removeprefix("/api/v1"), methods=["POST", "GET"], include_in_schema=False
)
async def tick(request: Request):
    state = request.app.state
    if not _tick_allowed(request):
        fail(404, "경로를 찾을 수 없습니다.")
    if not push_enabled(state.settings):
        return {"checked": 0, "sent": 0, "remaining": 0, "outcomes": {}, "push_enabled": False}
    return await run_tick(state, state.now())
