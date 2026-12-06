"""SQLAlchemy models (schema draft by master; WP1 owns afterwards).

Every row carries `mode`. Datetimes are stored as UTC (timezone-aware).
"""

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    type_annotation_map = {datetime: DateTime(timezone=True)}


class Household(Base):
    __tablename__ = "households"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    dong_code: Mapped[str | None] = mapped_column(String(10))  # None = 모름
    has_cooling: Mapped[str] = mapped_column(String(16))  # YesNoUnknown
    heating_type: Mapped[str] = mapped_column(String(32))  # HeatingType
    housing_type: Mapped[str] = mapped_column(String(32))  # HousingType
    # D-030 요금 환산의 가구별 입력. 모르면 NULL이고 그때는 config의 가정값을 쓴다.
    monthly_usage_kwh: Mapped[float | None] = mapped_column(Float)  # 지난달 고지서의 사용량
    cooling_power_w: Mapped[float | None] = mapped_column(Float)  # 냉방기 명판의 소비전력
    contract_type: Mapped[str | None] = mapped_column(String(16))  # low_voltage | high_voltage
    # D-037 제도 안내: 전기요금을 따로 내는가(YesNoUnknown). NULL = 답하지 않음
    pays_electricity_separately: Mapped[str | None] = mapped_column(String(16))
    # D-038 일조: 층(0 = 반지하), 큰 창 방향, 수원 장안구 시범 건물 ID. NULL = 모름
    floor: Mapped[int | None] = mapped_column(Integer)
    window_direction: Mapped[str | None] = mapped_column(String(2))
    building_id: Mapped[str | None] = mapped_column(String(40))
    # D-068 건물을 연결하지 않은 가구의 실내온도 추정 입력. 모두 선택이며 NULL = 모름.
    built_year: Mapped[int | None] = mapped_column(Integer)  # 준공연도(직접 입력)
    built_era: Mapped[str | None] = mapped_column(String(1))  # 연도는 모르고 고른 연식 구간 A~E
    is_top_floor: Mapped[str | None] = mapped_column(String(16))  # 최상층인가요 (YesNoUnknown)
    # D-053 요금 계산 입력. 모두 선택이며 NULL = 모름.
    meter_reading_day: Mapped[int | None] = mapped_column(Integer)  # 검침일(1~31)
    bill_discount_won: Mapped[int | None] = mapped_column(Integer)  # 고지서의 복지할인 금액
    last_bill_won: Mapped[int | None] = mapped_column(Integer)  # 지난달 전기요금
    monthly_budget_won: Mapped[int | None] = mapped_column(Integer)  # 이번 달 전기요금 목표
    # D-089: 이번 사용 기간에 지금까지 쓴 전기요금(사용자가 한전 앱 등에서 보고 입력한 값)과
    # 그 값을 입력한 날(한국 날짜). 검침값을 받지 않으므로 서버가 계산한 값이 아니다.
    bill_so_far_won: Mapped[int | None] = mapped_column(Integer)
    bill_so_far_on: Mapped[date | None] = mapped_column(Date)
    # D-052 가구별 알림·환기 설정. NULL = 기본값(config)을 쓴다.
    notify_recommendation: Mapped[bool | None] = mapped_column(Boolean)  # 행동 권고 알림
    notify_living: Mapped[bool | None] = mapped_column(Boolean)  # 생활 카드 알림
    # F-013 (D-080): 아침 옷차림 알림. 다른 항목과 달리 NULL 은 꺼짐이다(가구가 켜야 보낸다).
    notify_outfit: Mapped[bool | None] = mapped_column(Boolean)
    quiet_enabled: Mapped[bool | None] = mapped_column(Boolean)  # 방해 금지 시간을 쓸지
    quiet_start: Mapped[str | None] = mapped_column(String(5))  # "HH:MM" 한국 시간
    quiet_end: Mapped[str | None] = mapped_column(String(5))
    vent_start_c: Mapped[float | None] = mapped_column(Float)  # 직접 고른 환기 시작 온도
    vent_suggestion_dismissed_at: Mapped[datetime | None]
    demo_scenario: Mapped[str | None] = mapped_column(String(32))  # demo mode only
    demo_scenario_set_at: Mapped[datetime | None]
    created_at: Mapped[datetime]
    updated_at: Mapped[datetime]


class Session(Base):
    __tablename__ = "sessions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # random, sent signed in cookie
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    mode: Mapped[str] = mapped_column(String(8))
    created_at: Mapped[datetime]
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
    # Participation code this session was opened with (live requires one).
    code_id: Mapped[str | None] = mapped_column(ForeignKey("participation_codes.id"))
    # D-050: 아이디·비밀번호로 연 세션이면 그 계정. live는 code_id 또는 account_id가 있어야 한다.
    account_id: Mapped[str | None] = mapped_column(ForeignKey("accounts.id"))


class Account(Base):
    """D-050 회원 계정. 아이디와 비밀번호 해시만 둔다(이름·전화번호·이메일은 받지 않는다).
    한 계정 = 한 가구. 가구 정보를 넣기 전에는 household_id가 비어 있다."""

    __tablename__ = "accounts"
    __table_args__ = (UniqueConstraint("mode", "login_id"),)
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    login_id: Mapped[str] = mapped_column(String(32))
    password_hash: Mapped[str] = mapped_column(String(200))
    # D-059: 비밀번호를 잊었을 때 재설정 안내를 보낼 주소. 그 밖의 용도로 쓰지 않는다.
    email: Mapped[str | None] = mapped_column(String(254))
    household_id: Mapped[str | None] = mapped_column(ForeignKey("households.id"), index=True)
    # D-066: 가입 때 "만 14세 이상입니다"를 확인한 시각. 그 전에 만든 계정은 NULL 이다.
    age_confirmed_at: Mapped[datetime | None]
    # D-088: 가이드(투어)를 끝냈거나 건너뛴 시각. NULL = 아직 보지 않음. 한 번 남기면 지우지 않는다.
    tour_seen_at: Mapped[datetime | None]
    created_at: Mapped[datetime]
    last_login_at: Mapped[datetime | None]


class PasswordReset(Base):
    """D-059 비밀번호 재설정 요청. 토큰 원문은 저장하지 않고 HMAC 만 둔다. 한 번 쓰면 끝이다."""

    __tablename__ = "password_resets"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id"), index=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime]
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]


class ConsentRecord(Base):
    """D-050 동의·철회 기록. 고치지 않고 쌓기만 한다. 종류별 가장 최근 행이 지금 상태다."""

    __tablename__ = "consent_records"
    __table_args__ = (Index("ix_consent_records_account_kind", "account_id", "kind", "created_at"),)
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id"))
    mode: Mapped[str] = mapped_column(String(8), index=True)
    kind: Mapped[str] = mapped_column(String(16))  # privacy | notify
    version: Mapped[str] = mapped_column(String(32))  # 동의한 문구의 버전
    agreed: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[datetime]


class ParticipationCode(Base):
    """One code = one household. Only an HMAC of the code is stored, never the code itself."""

    __tablename__ = "participation_codes"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True)
    household_id: Mapped[str | None] = mapped_column(ForeignKey("households.id"), index=True)
    created_at: Mapped[datetime]
    last_used_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]  # set when re-issued; old code stops working


class LoginFailure(Base):
    """One wrong participation code. Kept in the DB so a lock holds across restarts and across
    server instances. Keys are HMACs of the device id or client IP, never the raw values."""

    __tablename__ = "login_failures"
    __table_args__ = (Index("ix_login_failures_key_failed_at", "key_hash", "failed_at"),)
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    key_hash: Mapped[str] = mapped_column(String(64))
    failed_at: Mapped[datetime]


class EnvironmentSnapshotRow(Base):
    __tablename__ = "environment_snapshots"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str | None] = mapped_column(ForeignKey("households.id"), index=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    dong_code: Mapped[str | None] = mapped_column(String(10))
    created_at: Mapped[datetime]
    data_status: Mapped[str] = mapped_column(String(16))
    values_json: Mapped[dict] = mapped_column(JSON)  # {EnvKey: EnvValue.model_dump(mode="json")}
    grid_json: Mapped[dict | None] = mapped_column(JSON)
    station_json: Mapped[dict | None] = mapped_column(JSON)
    errors_json: Mapped[list] = mapped_column(JSON)  # [ProviderError]; never contains keys
    demo_scenario: Mapped[str | None] = mapped_column(String(32))


class IndoorObservation(Base):
    __tablename__ = "indoor_observations"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    mode: Mapped[str] = mapped_column(String(8))
    temperature_c: Mapped[float] = mapped_column(Float)
    humidity_pct: Mapped[float | None] = mapped_column(Float)  # D-029, 모르면 NULL
    stickiness: Mapped[str | None] = mapped_column(String(8))  # D-036 끈적함 체감
    source: Mapped[str] = mapped_column(String(16))  # "manual"(온습도계) | "display"(D-036)
    location: Mapped[str | None] = mapped_column(String(32))
    observed_at: Mapped[datetime]
    entered_at: Mapped[datetime]


class RecommendationRow(Base):
    __tablename__ = "recommendations"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    snapshot_id: Mapped[str] = mapped_column(ForeignKey("environment_snapshots.id"))
    indoor_observation_id: Mapped[str | None] = mapped_column(ForeignKey("indoor_observations.id"))
    indoor_json: Mapped[dict | None] = mapped_column(JSON)  # effective IndoorReading used
    action_code: Mapped[str] = mapped_column(String(32))
    outcome: Mapped[str] = mapped_column(String(16))  # Outcome (QA X1)
    secondary_action: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), default="active")  # RecommendationStatus
    comfort_json: Mapped[dict | None] = mapped_column(JSON)  # ComfortContext used (QA X1)
    reason_codes: Mapped[list] = mapped_column(JSON)
    title: Mapped[str] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(String(1000))
    alternatives: Mapped[list] = mapped_column(JSON)
    withheld: Mapped[list] = mapped_column(JSON)
    data_status: Mapped[str] = mapped_column(String(16))
    rule_version: Mapped[str] = mapped_column(String(64))
    model_version: Mapped[str | None] = mapped_column(String(64))
    demo_scenario: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime]
    valid_until: Mapped[datetime]


class ActionEvent(Base):
    __tablename__ = "action_events"
    __table_args__ = (UniqueConstraint("household_id", "idempotency_key"),)
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    recommendation_id: Mapped[str] = mapped_column(ForeignKey("recommendations.id"), index=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    response: Mapped[str] = mapped_column(String(16))  # ActionResponse
    reason: Mapped[str | None] = mapped_column(String(32))  # DifficultReason
    verification: Mapped[str] = mapped_column(String(16), default="self_reported")
    idempotency_key: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime]


class ComfortFeedback(Base):
    __tablename__ = "comfort_feedback"
    __table_args__ = (UniqueConstraint("household_id", "idempotency_key"),)
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    recommendation_id: Mapped[str | None] = mapped_column(ForeignKey("recommendations.id"))
    mode: Mapped[str] = mapped_column(String(8), index=True)
    feeling: Mapped[str] = mapped_column(String(8))  # ComfortFeeling
    idempotency_key: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime]


class PushSubscription(Base):
    """A browser's Web Push subscription (D-031). The endpoint is a capability URL: never log it."""

    __tablename__ = "push_subscriptions"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    endpoint: Mapped[str] = mapped_column(String(2048), unique=True)
    p256dh: Mapped[str] = mapped_column(String(256))
    auth: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime]
    # 마지막으로 tick이 이 가구를 살핀 시각. 오래 안 본 가구부터 처리하는 데 쓴다.
    checked_at: Mapped[datetime | None] = mapped_column(index=True)


class NotificationEvent(Base):
    """알림 기준점의 변화 기록 (D-031). 가구의 가장 최근 행이 '지금 알고 있는 행동'이다.

    kind: sent(일반 알림) | safety(안전 알림) | silent(보내지 않고 기준점만 옮김)
    | living · preview · measure · outfit(권고가 아닌 알림) | opened(알림을 눌러 앱을 엶).
    """

    __tablename__ = "notification_events"
    __table_args__ = (
        Index("ix_notification_events_household_created", "household_id", "created_at"),
    )
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"))
    mode: Mapped[str] = mapped_column(String(8), index=True)
    recommendation_id: Mapped[str | None] = mapped_column(ForeignKey("recommendations.id"))
    action_code: Mapped[str] = mapped_column(String(32))
    kind: Mapped[str] = mapped_column(String(8))
    reason: Mapped[str] = mapped_column(String(24))
    delivered: Mapped[int] = mapped_column(Integer, default=0)  # 전달에 성공한 기기 수
    notify_version: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime]


class LivingCardEvent(Base):
    """생활 카드 '했어요' 기록 (D-035). 실천률 집계용이며 포인트가 아니다.

    같은 카드는 한국 날짜 하루에 한 번만 남는다. 덧붙이기만 한다.
    """

    __tablename__ = "living_card_events"
    __table_args__ = (
        UniqueConstraint("household_id", "code", "kst_date"),
        Index("ix_living_card_events_household_created", "household_id", "created_at"),
    )
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"))
    mode: Mapped[str] = mapped_column(String(8), index=True)
    code: Mapped[str] = mapped_column(String(32))  # LivingCardCode
    kst_date: Mapped[str] = mapped_column(String(10))  # YYYY-MM-DD (한국 날짜)
    living_version: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime]


class PreferenceEvent(Base):
    """D-052 설정 변경 기록. 누가(직접/제안 수락) 무엇을 어떤 근거로 바꿨는지 쌓는다."""

    __tablename__ = "preference_events"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    field: Mapped[str] = mapped_column(String(32))
    old_value: Mapped[str | None] = mapped_column(String(32))
    new_value: Mapped[str | None] = mapped_column(String(32))
    source: Mapped[str] = mapped_column(String(16))  # user | suggestion
    basis_json: Mapped[dict | None] = mapped_column(JSON)  # 제안을 수락했을 때 그 근거
    created_at: Mapped[datetime]


class OutdoorHourly(Base):
    """D-051 격자별 시간 외기 기록. 실내온도 추정에 최근 72시간이 필요해서 쌓는다.
    기온은 초단기실황 관측값, 하늘상태는 그 시각을 가리킨 초단기예보 값이다. 없는 값은 NULL이다."""

    __tablename__ = "outdoor_hourly"
    __table_args__ = (UniqueConstraint("mode", "nx", "ny", "hour_utc"),)
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    mode: Mapped[str] = mapped_column(String(8), index=True)
    nx: Mapped[int] = mapped_column(Integer)
    ny: Mapped[int] = mapped_column(Integer)
    hour_utc: Mapped[datetime]  # 그 시간의 시작 시각
    temp_c: Mapped[float | None] = mapped_column(Float)
    sky: Mapped[int | None] = mapped_column(Integer)  # 1 맑음, 3 구름많음, 4 흐림
    updated_at: Mapped[datetime]


class RegionContextRow(Base):
    __tablename__ = "region_contexts"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    mode: Mapped[str] = mapped_column(String(8))
    dong_code: Mapped[str | None] = mapped_column(String(10), index=True)
    sigungu: Mapped[str | None] = mapped_column(String(40))
    layer_name: Mapped[str] = mapped_column(String(200))
    indicator: Mapped[str] = mapped_column(String(200))
    value: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str | None] = mapped_column(String(32))
    base_year: Mapped[str | None] = mapped_column(String(16))
    direction: Mapped[str] = mapped_column(String(24))  # higher_is_better|_worse|unconfirmed
    aggregation: Mapped[str | None] = mapped_column(String(64))
    source: Mapped[str] = mapped_column(String(200))
    fetched_at: Mapped[datetime]
    raw_json: Mapped[dict | None] = mapped_column(JSON)


class DongStationMapping(Base):
    """Cached dong -> nearest AirKorea station. Resolved once, not per request."""

    __tablename__ = "dong_station_mappings"
    dong_code: Mapped[str] = mapped_column(String(10), primary_key=True)
    mode: Mapped[str] = mapped_column(String(8))
    station_name: Mapped[str] = mapped_column(String(64))
    station_addr: Mapped[str | None] = mapped_column(String(200))
    distance_km: Mapped[float | None] = mapped_column(Float)
    tm_x: Mapped[float | None] = mapped_column(Float)
    tm_y: Mapped[float | None] = mapped_column(Float)
    coord_system: Mapped[str] = mapped_column(String(64))
    source: Mapped[str] = mapped_column(String(200))
    resolved_at: Mapped[datetime]


class ProviderCallLog(Base):
    __tablename__ = "provider_call_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider: Mapped[str] = mapped_column(String(16), index=True)
    operation: Mapped[str] = mapped_column(String(64))
    cache_key: Mapped[str | None] = mapped_column(String(128))
    mode: Mapped[str] = mapped_column(String(8))
    called_at: Mapped[datetime] = mapped_column(index=True)
    success: Mapped[bool] = mapped_column(Boolean)
    http_status: Mapped[int | None]
    error_type: Mapped[str | None] = mapped_column(String(32))
    result_code: Mapped[str | None] = mapped_column(String(16))
    duration_ms: Mapped[int | None]


class ProviderCache(Base):
    """Shared observations and expiring leases; keys include provider and mode."""

    __tablename__ = "provider_cache"
    key: Mapped[str] = mapped_column(String(256), primary_key=True)
    provider: Mapped[str] = mapped_column(String(16))
    mode: Mapped[str] = mapped_column(String(8))
    payload: Mapped[dict | None] = mapped_column(JSON)
    observed_at: Mapped[datetime | None]
    fetched_at: Mapped[datetime | None]
    expires_at: Mapped[datetime | None]
    lock_owner: Mapped[str | None] = mapped_column(String(32))
    lock_expires_at: Mapped[datetime | None]
