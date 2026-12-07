"""알림(Web Push) 발송 판단과 전송 (DECISIONS D-031).

판단 원칙 — 가구마다 '기준점'(이 가구가 지금 알고 있다고 보는 행동)을 둔다:
  - 지금 권고의 행동이 기준점과 같으면 보내지 않는다.
  - 다르면 알리고 기준점을 옮긴다. 단 방해 금지 시간·하루 상한에 걸리면 보내지 않고
    기준점도 그대로 둔다. 그래야 아침이 되었을 때 여전히 달라져 있으면 그때 알린다.
  - 알릴 필요가 없는 행동(자료 부족 보류 등)으로 바뀌었거나, 앱에서 이미 답한 권고면
    보내지 않고 기준점만 조용히 옮긴다.
  - [4단계] 안전 알림은 방해 금지 시간과 하루 상한을 따르지 않는다.

생활 카드 알림 (D-039): 권고 알림을 보내지 않은 tick 에서, 지금 나가고 있는 생활 카드 중
`living_push_cards` 에 있는 카드를 카드별로 하루 한 번 알린다. 하루 상한·방해 금지 시간을
권고 알림과 함께 쓴다. 바깥 날씨·예보만으로 정하는 카드(빨래·열대야)는 자동으로 나가고,
집 안 값이 필요한 카드(결로)는 카드 자체가 온습도계 값이 막 입력됐을 때만 나오므로
'입력 직후에만' 알림이 된다.
기준값은 `config/notify_v1.yaml` 에만 둔다. 코드에 숫자를 쓰지 않는다.

이 모듈은 금액·포인트를 알림에 싣지 않는다. 알림 문구는 권고의 제목과 본문 그대로다.
"""

import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.domain.enums import ActionCode, LivingCardCode, Outcome

KST = ZoneInfo("Asia/Seoul")
log = logging.getLogger("onjip.notify")


class EveningPreview(BaseModel):
    """D-054 저녁 예고 알림: 오늘 밤 창문 열기 좋은 시간이 예보되면 자기 전에 한 번 알린다."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    window_start: time  # 이 시간대(한국 시간)에만 보낸다
    window_end: time

    @field_validator("window_start", "window_end", mode="before")
    @classmethod
    def _parse_time(cls, value):
        return time.fromisoformat(value) if isinstance(value, str) else value


class Backoff(BaseModel):
    """D-056 반응이 없으면 알림을 줄인다. 안전 알림에는 적용하지 않는다."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    # 마지막 반응(했어요·체감·집 안 온도 입력·생활 카드 응답) 뒤로 보낸 일반 알림이 이만큼 쌓이면
    reduce_after: int = Field(gt=0)
    reduced_daily_cap: int = Field(ge=0)  # 하루 상한을 이 값으로 낮춘다
    # 더 쌓이면 일반 알림 사이를 이 시간만큼 띄운다
    pause_after: int = Field(gt=0)
    pause_gap_h: int = Field(gt=0)

    def daily_cap(self, ignored: int, default: int) -> int:
        if self.enabled and ignored >= self.reduce_after:
            return min(default, self.reduced_daily_cap)
        return default

    def hold(self, ignored: int, last_sent_at: datetime | None, now: datetime) -> bool:
        return bool(
            self.enabled
            and ignored >= self.pause_after
            and last_sent_at is not None
            and now - last_sent_at < timedelta(hours=self.pause_gap_h)
        )


class MeasurePrompt(BaseModel):
    """D-063 온도 재기 요청 알림.

    직접 잰 집 안 온도가 없는 가구는 [3단계] 냉방·[4단계] 위험 안내를 받지 못한다
    (추정으로는 판단하지 않는다).
    추정이 '더울 수 있음'을 가리키면 냉방을 권하는 대신 온도를 한 번 재 달라고 하루 한 번 알린다.
    """

    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    window_start: time  # 이 시간대(한국 시간)에만 보낸다
    window_end: time

    @field_validator("window_start", "window_end", mode="before")
    @classmethod
    def _parse_time(cls, value):
        return time.fromisoformat(value) if isinstance(value, str) else value


class OutfitPush(BaseModel):
    """F-013 (D-080) 아침 옷차림 알림. 켠 가구에만, 이 시간대에 하루 한 번 보낸다."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    window_start: time  # 이 시간대(한국 시간)에만 보낸다
    window_end: time

    @field_validator("window_start", "window_end", mode="before")
    @classmethod
    def _parse_time(cls, value):
        return time.fromisoformat(value) if isinstance(value, str) else value


class NotifyConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    notify_version: str = Field(min_length=1)
    notify_actions: list[ActionCode] = Field(min_length=1)
    daily_cap: int = Field(ge=0)
    quiet_start: time
    quiet_end: time
    safety_reason_codes: list[str]
    safety_repeat_min: int = Field(gt=0)
    ttl_s: int = Field(gt=0)
    max_subscriptions_per_household: int = Field(gt=0)
    tick_budget_s: float = Field(gt=0)
    allowed_push_hosts: list[str] = Field(min_length=1)
    # D-039: 자동으로 알리는 생활 카드 (카드별 하루 한 번, 상한·방해 금지 시간을 따른다)
    living_push_cards: list[LivingCardCode] = []
    # D-054: 저녁 예고 알림. 없으면 보내지 않는다.
    evening_preview: EveningPreview | None = None
    # D-056: 권고 알림에 체감 답 버튼을 붙인다(별도의 '체감 묻기' 알림을 보내지 않는다).
    feedback_actions: bool = False
    # D-056: 반응이 없으면 알림을 줄인다. 없으면 줄이지 않는다.
    backoff: Backoff | None = None
    # D-062: 같은 행동의 권고 알림을 이 시간(분) 안에 다시 보내지 않는다. 없으면 제한하지 않는다.
    # 먼지 등급이 보통↔나쁨을 오갈 때 '열기 → 닫기 → 열기'가 되풀이되는 것을 막는다.
    repeat_gap_min: int | None = Field(default=None, gt=0)
    # D-063: 집 안 온도를 재 달라는 알림. 없으면 보내지 않는다.
    measure_prompt: "MeasurePrompt | None" = None
    # F-013 (D-080): 아침 옷차림 알림. 없으면 보내지 않고, 설정 화면에도 항목이 나오지 않는다.
    outfit_push: OutfitPush | None = None

    @field_validator("quiet_start", "quiet_end", mode="before")
    @classmethod
    def _parse_time(cls, value):
        return time.fromisoformat(value) if isinstance(value, str) else value

    def is_quiet(self, now: datetime) -> bool:
        """방해 금지 시간인가(기본값 기준). 시작이 끝보다 늦으면 자정을 넘는 구간으로 본다."""
        return in_quiet(now, self.quiet_start, self.quiet_end)

    def is_allowed_endpoint(self, endpoint: str) -> bool:
        """허용한 푸시 서비스의 https 주소인가 (서버가 임의 주소로 요청하지 않게 한다)."""
        try:
            parts = urlsplit(endpoint)
        except ValueError:
            return False
        host = (parts.hostname or "").lower()
        if parts.scheme != "https" or not host or parts.username or parts.password:
            return False
        return any(
            host.endswith(allowed) if allowed.startswith(".") else host == allowed
            for allowed in self.allowed_push_hosts
        )


def in_quiet(now: datetime, start: time, end: time) -> bool:
    local = now.astimezone(KST).time()
    if start == end:
        return False  # 길이 0인 구간
    if start <= end:
        return start <= local < end
    return local >= start or local < end


@dataclass(frozen=True)
class HouseholdPrefs:
    """D-052 가구별 알림 설정. 값이 없는 항목은 기본값(config)을 쓴다.

    안전 알림([4단계])은 여기에 없다. 가구가 끌 수 없다.
    """

    recommendation: bool = True
    living: bool = True
    quiet_enabled: bool = True
    quiet_start: time | None = None
    quiet_end: time | None = None
    # F-013: 옷차림 알림은 가구가 켠 경우에만 보낸다(다른 항목과 달리 값이 없으면 꺼짐).
    outfit: bool = False

    def is_quiet(self, now: datetime, config: "NotifyConfig") -> bool:
        if not self.quiet_enabled:
            return False
        return in_quiet(
            now, self.quiet_start or config.quiet_start, self.quiet_end or config.quiet_end
        )


def household_prefs(household) -> HouseholdPrefs:
    def clock(value):
        return time.fromisoformat(value) if value else None

    def flag(value):
        return True if value is None else bool(value)

    return HouseholdPrefs(
        recommendation=flag(household.notify_recommendation),
        living=flag(household.notify_living),
        quiet_enabled=flag(household.quiet_enabled),
        quiet_start=clock(household.quiet_start),
        quiet_end=clock(household.quiet_end),
        outfit=bool(household.notify_outfit),
    )


def load_notify_config(path: Path) -> NotifyConfig:
    return NotifyConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


def kst_day_start(now: datetime) -> datetime:
    """한국 시간 기준 오늘 0시. UTC 로 바꿔 돌려준다(tz-aware).

    DB 의 시각과 견주는 데 쓴다. SQLite 는 시간대를 저장하지 않고 적힌 숫자끼리 견주므로,
    한국 시간 표기 그대로 넘기면 0~9시(UTC 로는 전날)에 남긴 기록이 '오늘'에서 빠진다(D-082).
    """
    return now.astimezone(KST).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


@dataclass(frozen=True)
class Decision:
    send: bool
    reason: str  # 집계용. 보낼 때는 "transition" | "safety"
    rebase: bool = False  # 기준점을 지금 행동으로 옮길지 (보낼 때는 전송에 성공해야 옮긴다)
    safety: bool = False


def decide(
    *,
    recommendation,
    baseline_action: str | None,
    answered: bool,
    sent_today: int,
    last_safety_sent_at: datetime | None,
    last_safety_action: str | None,
    now: datetime,
    config: NotifyConfig,
    prefs: HouseholdPrefs | None = None,
    backoff_hold: bool = False,
    last_same_action_sent_at: datetime | None = None,
    baseline_safety: bool = False,
) -> Decision:
    """이 권고를 지금 알릴지 정한다. 입력은 모두 호출하는 쪽이 DB에서 읽어 넘긴다.

    baseline_safety: 기준점이 된 권고가 이미 안전 단계였는가(D-095).
    """
    prefs = prefs or HouseholdPrefs()
    action = recommendation.action_code
    safety = any(code in config.safety_reason_codes for code in recommendation.reason_codes)
    if baseline_action is None:
        # 알림을 막 켠 가구다. 방금 앱에서 본 내용을 다시 보내지 않고 기준점만 잡는다.
        return Decision(False, "first_seen", rebase=True)
    # D-095: 행동 코드가 같아도 안전 단계로 올라간 것은 달라진 것으로 본다.
    # [3단계] 냉방과 [4단계] 위험은 행동 코드가 같다(냉방기가 없는 집은 둘 다 더위 주의).
    escalated = safety and not baseline_safety
    if action == baseline_action and not escalated:
        return Decision(False, "same_action")
    if recommendation.outcome != Outcome.ADVICE or action not in config.notify_actions:
        return Decision(False, "not_actionable", rebase=True)
    if answered:
        return Decision(False, "answered", rebase=True)  # 이미 앱에서 보고 답한 권고다
    if safety:
        if (
            last_safety_sent_at is not None
            and last_safety_action == action
            and now - last_safety_sent_at < timedelta(minutes=config.safety_repeat_min)
        ):
            return Decision(False, "safety_repeat", safety=True)
        return Decision(True, "safety", rebase=True, safety=True)
    if not prefs.recommendation:
        # D-052: 가구가 행동 권고 알림을 껐다.
        # 기준점만 옮겨, 다시 켰을 때 묵은 알림이 가지 않게 한다.
        return Decision(False, "pref_off", rebase=True)
    if prefs.is_quiet(now, config):
        return Decision(False, "quiet_hours")
    if backoff_hold:
        # D-056: 반응 없이 알림이 쌓였다. 잠시 쉰다(기준점은 그대로 — 쉬는 시간이 지나면 알린다).
        return Decision(False, "backoff")
    if (
        config.repeat_gap_min is not None
        and last_same_action_sent_at is not None
        and now - last_same_action_sent_at < timedelta(minutes=config.repeat_gap_min)
    ):
        # D-062: 방금 같은 행동을 알렸다. 기준점은 그대로 둔다.
        # 간격이 지난 뒤에도 달라져 있으면 그때 알린다.
        return Decision(False, "repeat_gap")
    if sent_today >= config.daily_cap:
        return Decision(False, "daily_cap")
    return Decision(True, "transition", rebase=True)


def pick_living_card(
    *,
    cards,
    pushed_today,
    sent_today: int,
    now: datetime,
    config,
    prefs: HouseholdPrefs | None = None,
):
    """알릴 생활 카드 하나를 고른다. (카드 또는 None, 집계용 사유)."""
    prefs = prefs or HouseholdPrefs()
    if not prefs.living:
        return None, None  # D-052: 가구가 생활 카드 알림을 껐다
    candidates = [
        card
        for card in cards
        if card.code in config.living_push_cards and card.code not in pushed_today
    ]
    if not candidates:
        return None, None
    if prefs.is_quiet(now, config):
        return None, "living_quiet_hours"
    if sent_today >= config.daily_cap:
        return None, "living_daily_cap"
    # 설정에 적은 순서가 우선순위다.
    candidates.sort(key=lambda card: config.living_push_cards.index(card.code))
    return candidates[0], "living"


PREVIEW_ACTION = "EVENING_PREVIEW"


@dataclass(frozen=True)
class Preview:
    at: datetime  # 창문 열기 좋아지는 첫 예보 시각
    temp_c: float
    muggy: bool = False  # D-065: 환기는 되지만 바깥 공기가 조금 습하다


def find_preview(*, forecast_hours, threshold_c: float, dry_enough, now: datetime, muggy=None):
    """예보에서 '바깥이 충분히 시원하고 비가 없고 습하지 않은' 첫 시각을 찾는다. 없으면 None.

    기온·강수·습도 가운데 하나라도 확인되지 않은 시각은 조건이 성립한 것으로 보지 않는다.
    """
    for hour in sorted(forecast_hours, key=lambda h: h.valid_at):
        if hour.valid_at <= now:
            continue
        if hour.temp_c is None or hour.pty is None or hour.humidity_pct is None:
            continue
        if (
            hour.temp_c <= threshold_c
            and hour.pty == 0
            and dry_enough(hour.temp_c, hour.humidity_pct)
        ):
            return Preview(
                hour.valid_at,
                hour.temp_c,
                bool(muggy and muggy(hour.temp_c, hour.humidity_pct)),
            )
    return None


def decide_preview(
    *,
    now: datetime,
    config: NotifyConfig,
    prefs: HouseholdPrefs,
    sent_today: int,
    sent_preview_today: bool,
) -> str | None:
    """예고 알림을 보낼 수 없는 사유. 보내도 되면 None."""
    cfg = config.evening_preview
    if cfg is None or not cfg.enabled or not prefs.recommendation:
        return "off"
    if not in_quiet(now, cfg.window_start, cfg.window_end):  # 같은 '시간대 안인가' 계산을 쓴다
        return "off"
    if sent_preview_today:
        return "off"
    if prefs.is_quiet(now, config):
        return "preview_quiet_hours"
    if sent_today >= config.daily_cap:
        return "preview_daily_cap"
    return None


def build_preview_payload(preview: Preview, *, demo: bool = False) -> str:
    """저녁 예고 알림. 예보 값(바깥 기온)만 싣고 집 안 온도는 싣지 않는다."""
    hour = preview.at.astimezone(KST).hour
    return json.dumps(
        {
            "title": (DEMO_PREFIX if demo else "") + "오늘 밤 창문 열기 좋은 시간이 와요",
            "body": f"{hour}시쯤 바깥이 {preview.temp_c:g}℃까지 내려갈 것으로 예보됐어요. "
            "집 안이 덥다면 자기 전에 창문을 열어 두세요. "
            + ("바깥 공기가 조금 습해서 꿉꿉할 수 있어요. " if preview.muggy else "")
            + "비가 오거나 먼지가 나쁘면 닫아 주세요.",
            "url": "/home",
            "tag": "onjip-preview",
        },
        ensure_ascii=False,
    )


DEMO_PREFIX = "[시연] "

MEASURE_ACTION = "MEASURE_PROMPT"


def decide_measure(
    *,
    now: datetime,
    config: NotifyConfig,
    prefs: HouseholdPrefs,
    sent_today: int,
    sent_measure_today: bool,
) -> str | None:
    """온도 재기 요청을 보낼 수 없는 사유. 보내도 되면 None. 해당 없으면 "off"."""
    cfg = config.measure_prompt
    if cfg is None or not cfg.enabled or not prefs.recommendation:
        return "off"
    if not in_quiet(now, cfg.window_start, cfg.window_end):  # '시간대 안인가' 계산을 함께 쓴다
        return "off"
    if sent_measure_today:
        return "off"
    if prefs.is_quiet(now, config):
        return "measure_quiet_hours"
    if sent_today >= config.daily_cap:
        return "measure_daily_cap"
    return None


def build_measure_payload(*, demo: bool = False) -> str:
    """온도 재기 요청. 추정 온도 숫자는 싣지 않고, 냉방을 권하지도 않는다(D-051·D-063)."""
    return json.dumps(
        {
            "title": (DEMO_PREFIX if demo else "") + "집 안 온도를 한 번 재 주세요",
            "body": "지금 집 안이 더울 수 있어요(추정). 온도계로 재서 알려 주시면 "
            "냉방이 필요한지 정확하게 안내할게요.",
            "url": "/home",
            "tag": "onjip-measure",
        },
        ensure_ascii=False,
    )


OUTFIT_ACTION = "OUTFIT"
OUTFIT_TITLE = "오늘 옷차림 · 참고용"


def decide_outfit(
    *,
    now: datetime,
    config: NotifyConfig,
    prefs: HouseholdPrefs,
    sent_today: int,
    sent_outfit_today: bool,
    safety_today: bool,
) -> str | None:
    """옷차림 알림을 보낼 수 없는 사유. 보내도 되면 None. 해당 없으면 "off".

    sent_today 는 오늘 보낸 일반 알림 수다(하루 상한을 함께 쓴다).
    safety_today: 오늘 안전 알림이 나갔거나 지금 위험 단계다.
    안전이 먼저이므로 그날은 보내지 않는다.
    반응 없을 때 줄이기(D-056)는 적용하지 않는다.
    읽기만 하면 되는 알림이라 누르지 않는 것이 보통이다.
    """
    cfg = config.outfit_push
    if cfg is None or not cfg.enabled or not prefs.outfit:
        return "off"
    if not in_quiet(now, cfg.window_start, cfg.window_end):  # '시간대 안인가' 계산을 함께 쓴다
        return "off"
    if sent_outfit_today:
        return "off"
    if safety_today:
        return "outfit_safety_first"
    if prefs.is_quiet(now, config):
        return "outfit_quiet_hours"
    if sent_today >= config.daily_cap:
        return "outfit_daily_cap"
    return None


def build_outfit_payload(body: str, *, demo: bool = False) -> str:
    """옷차림 알림. 제목에 참고용임을 밝히고, 누르면 옷차림 화면(/outfit)이 열린다."""
    return json.dumps(
        {
            "title": (DEMO_PREFIX if demo else "") + OUTFIT_TITLE,
            "body": body,
            "url": "/outfit",
            "tag": "onjip-outfit",
        },
        ensure_ascii=False,
    )


# D-056: 알림에서 바로 답하는 체감 버튼. 값은 ComfortFeeling 과 같아야 한다.
# D-062: 두 개만 싣는다. 크롬은 알림 버튼을 두 개까지만 보여 주고(Notification.maxActions),
# 여름 안내에 붙는 버튼이라 '추워요'는 앱에서 답하게 한다. 이름은 화면의 체감 탭과 같다.
FEEDBACK_ACTIONS = (
    {"action": "hot", "title": "더워요"},
    {"action": "ok", "title": "좋아요"},
)


def build_payload(recommendation, *, demo: bool = False, ask_feeling: bool = False) -> str:
    """기기에 보낼 내용. 권고의 제목과 본문 그대로이며 금액·포인트는 싣지 않는다.

    demo 모드의 알림은 제목에 시연임을 밝힌다(시연 값을 실제 안내로 읽지 않게).
    ask_feeling 이면 체감 답 버튼을 함께 싣는다(D-056). 누르면 이 권고에 체감이 기록된다.
    """
    payload = {
        "title": (DEMO_PREFIX if demo else "") + recommendation.title,
        "body": recommendation.message,
        "url": "/home",
        "tag": "onjip-recommendation",
        "recommendation_id": recommendation.id,
    }
    if ask_feeling:
        payload["actions"] = list(FEEDBACK_ACTIONS)
    return json.dumps(payload, ensure_ascii=False)


def build_living_payload(card, *, demo: bool = False) -> str:
    """생활 카드 알림. 카드의 제목과 본문 그대로다."""
    return json.dumps(
        {
            "title": (DEMO_PREFIX if demo else "") + card.title,
            "body": card.message,
            "url": "/home",
            "tag": f"onjip-living-{card.code}",
        },
        ensure_ascii=False,
    )


@dataclass(frozen=True)
class SendResult:
    ok: bool
    gone: bool = False  # 푸시 서비스가 '없는 구독'이라고 답함 → 지워야 한다
    status: int | None = None


def build_test_payload(*, demo: bool = False) -> str:
    return json.dumps(
        {
            "title": (DEMO_PREFIX if demo else "") + "시온 알림이 켜졌어요",
            "body": "할 일이 바뀔 때만 알려 드릴게요.",
            "url": "/settings",
            "tag": "onjip-test",
        },
        ensure_ascii=False,
    )


def generate_vapid_keypair() -> tuple[str, str]:
    """새 VAPID 키 쌍을 (공개 키, 비밀 키)로 돌려준다. 둘 다 base64url 문자열이다.

    공개 키는 브라우저의 `applicationServerKey`로 쓰는 65바이트 비압축 좌표,
    비밀 키는 32바이트 원시 값이다. 운영 키는 `scripts/generate_vapid_keys.py`로 만든다.
    """
    from base64 import urlsafe_b64encode

    from cryptography.hazmat.primitives import serialization
    from py_vapid import Vapid

    vapid = Vapid()
    vapid.generate_keys()
    public = vapid.public_key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    private = vapid.private_key.private_numbers().private_value.to_bytes(32, "big")
    return tuple(urlsafe_b64encode(raw).rstrip(b"=").decode() for raw in (public, private))


def _push_session():
    import requests

    session = requests.Session()
    session.max_redirects = 0  # 허용한 푸시 서비스 밖으로 따라가지 않는다
    return session


def send_webpush(
    subscription, payload: str, *, settings, config: NotifyConfig, session=None
) -> SendResult:
    """푸시 서비스로 한 건 보낸다(동기 호출). 구독 주소나 키는 로그에 남기지 않는다."""
    from pywebpush import WebPushException, webpush

    try:
        webpush(
            subscription_info={
                "endpoint": subscription.endpoint,
                "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
            },
            data=payload,
            vapid_private_key=settings.vapid_private_key.get_secret_value(),
            vapid_claims={"sub": settings.vapid_subject},
            ttl=config.ttl_s,
            timeout=settings.http_timeout_s,
            requests_session=session or _push_session(),
        )
    except WebPushException as exc:
        status = getattr(exc.response, "status_code", None)
        log.warning("web push failed status=%s", status)
        return SendResult(ok=False, gone=status in (404, 410), status=status)
    except Exception as exc:  # 네트워크 오류 등. 다음 tick에서 다시 판단한다
        log.warning("web push error type=%s", type(exc).__name__)
        return SendResult(ok=False)
    return SendResult(ok=True)
