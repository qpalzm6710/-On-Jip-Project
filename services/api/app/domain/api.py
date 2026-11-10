"""Internal API request/response schemas (design 14, P0 paths). Master-owned contract.

The exported OpenAPI document lives at docs/openapi_p0.json (regenerate with
`uv run python scripts/export_openapi.py`).

Error responses use {"error": {"code": ErrorCode, "message": str}} with codes from design 14.2.
"""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from .enums import (
    ActionCode,
    ActionResponse,
    CodeStatus,
    ComfortFeeling,
    DataStatus,
    DemoScenario,
    DifficultReason,
    EnvKey,
    HeatingType,
    HousingType,
    LivingCardCode,
    LivingCardKind,
    Mode,
    Outcome,
    ProviderErrorType,
    Quality,
    YesNoUnknown,
)
from .env import UtcDatetime


class ErrorCode(StrEnum):
    AUTH_REQUIRED = "AUTH_REQUIRED"
    FORBIDDEN = "FORBIDDEN"
    NOT_FOUND = "NOT_FOUND"
    VALIDATION_ERROR = "VALIDATION_ERROR"
    DATA_STALE = "DATA_STALE"
    PROVIDER_UNAVAILABLE = "PROVIDER_UNAVAILABLE"
    CONFLICT = "CONFLICT"
    RATE_LIMITED = "RATE_LIMITED"  # too many wrong participation codes


class ErrorBody(BaseModel):
    code: ErrorCode
    message: str


class ErrorResponse(BaseModel):
    error: ErrorBody


# ---------- regions ----------


class RegionOut(BaseModel):
    dong_code: str
    sido: str
    sigungu: str
    eupmyeondong: str
    label: str  # "경기도 수원시장안구 파장동"


class RegionSearchResponse(BaseModel):
    items: list[RegionOut]


# ---------- households ----------


# D-030 요금 환산의 가구별 입력. 범위는 판단 기준값이 아니라 오입력을 거르는 입력 검증이다
# (예: 원 단위 금액을 kWh 칸에 넣는 실수). 주택용 가구의 현실적인 상한보다 넉넉하게 둔다.
MonthlyUsageKwh = Annotated[float, Field(gt=0, le=3000)]
CoolingPowerW = Annotated[float, Field(gt=0, le=10000)]
TariffContract = Literal["low_voltage", "high_voltage"]
TariffBasis = Literal["household", "partial", "assumed"]


class HouseholdIn(BaseModel):
    """POST /api/v1/households. dong_code=None means 모름. All fields accept 'unknown'."""

    dong_code: str | None = Field(default=None, description="From /api/v1/regions only; null=모름")
    has_cooling: YesNoUnknown = YesNoUnknown.UNKNOWN
    heating_type: HeatingType = HeatingType.UNKNOWN
    housing_type: HousingType = HousingType.UNKNOWN
    # D-030 요금 환산의 가구별 입력. 모두 선택이며 null=모름(그때는 가정값으로 계산한다).
    monthly_usage_kwh: MonthlyUsageKwh | None = None
    cooling_power_w: CoolingPowerW | None = None
    contract_type: TariffContract | None = None


class HouseholdPatch(BaseModel):
    """PATCH /api/v1/households/current. Omitted fields unchanged; explicit null dong_code=모름.

    D-030의 세 요금 입력도 explicit null이 '모름으로 되돌리기'다.
    """

    dong_code: str | None = None
    has_cooling: YesNoUnknown | None = None
    heating_type: HeatingType | None = None
    housing_type: HousingType | None = None
    monthly_usage_kwh: MonthlyUsageKwh | None = None
    cooling_power_w: CoolingPowerW | None = None
    contract_type: TariffContract | None = None


class HouseholdOut(BaseModel):
    id: str
    mode: Mode
    dong_code: str | None
    region: RegionOut | None
    has_cooling: YesNoUnknown
    heating_type: HeatingType
    housing_type: HousingType
    created_at: UtcDatetime
    updated_at: UtcDatetime
    monthly_usage_kwh: float | None = None  # D-030, null=모름
    cooling_power_w: float | None = None
    contract_type: TariffContract | None = None
    # D-035: 가구 위치를 설정했는가. 좌표 자체는 어떤 응답에도 싣지 않는다.
    location_set: bool = False
    # 이 배포에서 가구 위치 기능이 켜져 있는가(HOUSEHOLD_LOCATION_ENABLED). 꺼져 있으면 화면에 없다.
    location_available: bool = False


class HouseholdLocationIn(BaseModel):
    """가구 위치 (D-035). 서버가 약 100m 단위로 반올림해 저장한다."""

    lat: float = Field(ge=33, le=39)
    lon: float = Field(ge=124, le=132)


# ---------- home ----------


class EnvValueOut(BaseModel):
    key: EnvKey
    value: float | None  # null whenever quality == missing
    unit: str
    source: str
    observed_at: UtcDatetime | None
    fetched_at: UtcDatetime
    quality: Quality
    mode: Mode
    note: str | None = None


class StationOut(BaseModel):
    station_name: str
    addr: str | None = None
    distance_km: float | None = None


class ProviderErrorOut(BaseModel):
    provider: str
    error_type: ProviderErrorType
    result_code: str | None = None
    result_msg: str | None = None
    occurred_at: UtcDatetime


class ForecastHourOut(BaseModel):
    valid_at: UtcDatetime
    temp_c: float | None = None
    humidity_pct: float | None = None
    pty: float | None = None
    wind_ms: float | None = None


class ForecastOut(BaseModel):
    """앞으로 6시간 이내의 예보 (D-032). quality 가 valid 가 아니면 화면에 값을 쓰지 않는다."""

    source: str
    issued_at: UtcDatetime | None  # 발표 시각
    fetched_at: UtcDatetime
    quality: Quality
    mode: Mode
    hours: list[ForecastHourOut] = Field(default_factory=list)  # 지금 이후의 시각만
    error_type: ProviderErrorType | None = None


class OutdoorOut(BaseModel):
    values: dict[EnvKey, EnvValueOut]  # every key present; missing values have value=null
    station: StationOut | None
    grid: dict[str, int] | None  # {"nx":..,"ny":..}
    errors: list[ProviderErrorOut]
    # D-032: 초단기예보. 연결되지 않았거나 동네를 모르면 null.
    forecast: ForecastOut | None = None


class IndoorOut(BaseModel):
    """Present only when an effective indoor reading exists; otherwise HomeResponse.indoor=null."""

    observation_id: str | None
    temperature_c: float
    source: str  # "manual" | "demo"
    observed_at: UtcDatetime
    entered_at: UtcDatetime
    quality: Quality  # valid | stale
    humidity_pct: float | None = None  # D-029: 실내 상대습도(%). 입력한 가구만 값이 있다


class RecommendationOut(BaseModel):
    recommendation_id: str
    mode: Mode
    action_code: ActionCode
    outcome: Outcome  # advice: show 했어요/하기 어려워요/나중에; hold/no_match: hide them
    secondary_action: ActionCode | None = None  # e.g. USE_COOLING alongside CLOSE_WINDOW
    title: str
    message: str
    reason_codes: list[str]
    alternatives: list[str]
    withheld: list[ActionCode]
    data_status: DataStatus
    rule_version: str
    model_version: str | None = None
    snapshot_id: str
    created_at: UtcDatetime
    valid_until: UtcDatetime
    control_allowed: bool = False


class NoticeCode(StrEnum):
    ALERTS_NOT_CONNECTED = "ALERTS_NOT_CONNECTED"  # 기상청 특보 미연결 안내
    HEAT_RULES_V1 = "HEAT_RULES_V1"  # 하절기 4단계 확정 기준 안내 (D-024)
    DEMO_DATA = "DEMO_DATA"  # "시연 데이터"
    REGION_UNKNOWN = "REGION_UNKNOWN"  # 행정동 미선택 → 외기 자료 없음
    REGION_CONTEXT_PENDING = "REGION_CONTEXT_PENDING"  # "지역 열환경 자료 준비 중"
    REGION_CONTEXT_UNCONFIRMED = "REGION_CONTEXT_UNCONFIRMED"  # "해석 확인 중"
    PROVIDER_KEY_PENDING = "PROVIDER_KEY_PENDING"  # 키 미활성/미설정


class Notice(BaseModel):
    code: NoticeCode
    message: str


class RegionContextOut(BaseModel):
    """경기기후플랫폼 더위 강도 등급 (D-025). 실외 더위 강도이며 실내 상태가 아니다.

    등급은 시군 안에서 매긴 상대 등급이고 방향이 미확인이라, direction이 "unconfirmed"면
    화면은 '기준 확인 중(참고용)' 배지를 함께 보여야 한다.
    """

    status: str  # "완료" | "다운로드 파일로 대체" | "외부 승인 대기" | "자료 미확보"
    indicator: str | None = None
    value: float | None = None
    unit: str | None = None
    base_year: str | None = None
    direction: str | None = None
    source: str | None = None
    display_text: str  # e.g. "지역 열환경 자료 준비 중"
    # 다중 지점 샘플링 요약 근거 (한 점은 행정동을 대표하지 못한다)
    sample_count: int = 0
    nodata_count: int = 0
    summary_method: str | None = None
    value_min: float | None = None
    value_max: float | None = None


class ShelterOut(BaseModel):
    """[4단계] 냉방 가동이 어려운 가구에 안내할 무더위쉼터 (경기기후플랫폼 swtr_rstar)."""

    name: str
    road_address: str | None = None
    lotno_address: str | None = None
    facility_type: str | None = None
    aircon_count: int | None = None
    capacity: int | None = None
    night_open: bool | None = None
    holiday_open: bool | None = None
    manager_name: str | None = None
    manager_tel: str | None = None
    distance_km: float | None = None
    data_base_date: str | None = None


class ReportOut(BaseModel):
    """체감형 '안심·절약 기록' 리포트 (D-026). 확정본 0.7절의 세 가지 체감 지표.

    모든 수치는 거주자의 자기보고('했어요')에 기반한 추정이다. 실제 냉방 가동 여부나 실내
    온도 변화를 측정하지 않는다. 요금 환산 근거가 확정되기 전에는 saved_won 이 None 이고
    화면은 금액 대신 '요금 환산 기준 확인 중'을 보여 준다.
    """

    report_version: str
    period_days: int
    # [1] 비용 체감
    ventilation_done_count: int = 0
    saved_cooling_minutes: int = 0
    saved_kwh: float | None = None  # 아낀 전력량. 요금 기준 확정 전에는 None
    saved_won: int | None = None  # 누진 한계비용 기준 절감액 (D-028)
    tariff_confirmed: bool = False
    # 금액이 무엇을 기준으로 계산됐는가 (D-030). 금액이 없으면 None.
    #   household = 월 사용량·소비전력 모두 가구 입력 / partial = 하나만 / assumed = 둘 다 가정값
    tariff_basis: TariffBasis | None = None
    # [2] 건강 체감
    protected_minutes: int = 0
    protective_done_count: int = 0
    # [3] 쾌적 체감
    comfort_total: int = 0
    comfort_ok_count: int = 0
    comfort_ok_rate: float | None = None  # 응답이 없으면 None (0%로 단정하지 않는다)
    hot_to_ok_count: int = 0


class MyResponses(BaseModel):
    action: ActionResponse | None = None
    action_reason: DifficultReason | None = None
    comfort: ComfortFeeling | None = None


class HomeContextOut(BaseModel):
    """가구 위치 주변의 더위 강도 등급 요약 (D-035).

    동 요약(region_context)과 같은 자료·같은 한계다: 실외 값이고, 시군 안의 상대 등급이며,
    방향이 미확인이면 '기준 확인 중' 배지를 함께 보여야 한다. 4단계 판단에 쓰지 않는다.
    """

    value: float
    unit: str | None = None
    direction: str
    source: str
    sample_count: int
    nodata_count: int
    summary_method: str | None = None
    value_min: float | None = None
    value_max: float | None = None


class LivingCardOut(BaseModel):
    """생활 카드 (D-033). 4단계 권고와 별개인 참고 안내다.

    기준이 확정본에 없는 가정값이므로 화면은 카드마다 '시범 기준'을 밝힌다.
    """

    code: LivingCardCode
    kind: LivingCardKind
    title: str
    message: str
    basis: list[str]  # 무엇을 보고 판단했는지
    # D-034: '했어요'를 누르면 받을 포인트. 0이면 버튼이 없다(알림성 카드·적립 꺼짐·위험 구간).
    points: int = 0
    done_today: bool = False  # 오늘 이미 '했어요'를 눌렀는가


class PointsSummary(BaseModel):
    """홈에 보이는 뽀송 캐시 요약 (D-034). 위험 안내 중이면 응답에 아예 싣지 않는다."""

    balance: int
    today_earned: int
    daily_cap: int
    action_points: int  # 지금 권고에 '했어요'를 누르면 받을 포인트 (0 = 대상 아님)


class HomeResponse(BaseModel):
    mode: Mode
    household: HouseholdOut
    status_sentence: str
    data_status: DataStatus
    recommendation: RecommendationOut
    outdoor: OutdoorOut
    indoor: IndoorOut | None
    region_context: RegionContextOut
    # D-035: 가구 위치를 설정했고 자료를 얻었을 때만. 없으면 null.
    home_context: HomeContextOut | None = None
    shelters: list[ShelterOut] = []
    notices: list[Notice]
    rule_version: str
    my_responses: MyResponses  # this household's answers to the current recommendation
    # D-033: 생활 카드. 낼 것이 없거나 위험 구간이면 빈 목록.
    living_cards: list[LivingCardOut] = []
    living_version: str | None = None
    # D-034: 적립이 꺼져 있거나 위험 안내 중이면 null.
    points: PointsSummary | None = None
    demo_scenario: DemoScenario | None = None  # demo mode only, always null in live
    generated_at: UtcDatetime


# ---------- indoor ----------


class IndoorIn(BaseModel):
    temperature_c: float = Field(ge=-10, le=50)
    # D-029: 온습도계가 있는 가구만 입력. 0은 관측될 수 없는 값이라 받지 않는다
    humidity_pct: float | None = Field(default=None, gt=0, le=100)
    observed_at: UtcDatetime | None = None  # default: now
    location: str | None = Field(default=None, max_length=32)


class IndoorCreated(BaseModel):
    observation_id: str
    temperature_c: float
    humidity_pct: float | None = None
    source: str
    observed_at: UtcDatetime
    entered_at: UtcDatetime


# ---------- actions & comfort ----------


class ActionIn(BaseModel):
    response: ActionResponse
    reason: DifficultReason | None = None  # only meaningful with response=difficult
    idempotency_key: str = Field(min_length=8, max_length=80)


class ActionOut(BaseModel):
    action_event_id: str
    recommendation_id: str
    response: ActionResponse
    reason: DifficultReason | None
    created_at: UtcDatetime
    duplicate: bool  # true if this idempotency_key was already stored (no new row)
    # D-034: 이 응답으로 이번에 새로 적립된 포인트. 대상이 아니거나 이미 적립했으면 0.
    points_awarded: int = 0


class LivingCardDoneOut(BaseModel):
    code: LivingCardCode
    points_awarded: int  # 이번에 새로 적립된 포인트 (이미 했거나 상한이면 0)
    already_done: bool
    balance: int


class PointEntry(BaseModel):
    created_at: UtcDatetime
    kind: Literal["action", "living"]
    code: str  # ActionCode | LivingCardCode
    points: int


class PointsOut(BaseModel):
    """뽀송 캐시 (D-034). 자기보고 기반 적립이며 금액이 아니다. 교환은 아직 없다."""

    enabled: bool
    points_version: str
    balance: int
    today_earned: int
    daily_cap: int
    redeemable: bool  # 쓸 수 있는 곳이 있는가. 제휴 전이라 항상 false
    recent: list[PointEntry]  # 최신순


class ComfortIn(BaseModel):
    feeling: ComfortFeeling
    recommendation_id: str | None = None
    idempotency_key: str = Field(min_length=8, max_length=80)


class ComfortOut(BaseModel):
    comfort_feedback_id: str
    recommendation_id: str | None
    feeling: ComfortFeeling
    created_at: UtcDatetime
    duplicate: bool


# ---------- history ----------


class HistoryItemType(StrEnum):
    RECOMMENDATION = "recommendation"
    ACTION = "action"
    COMFORT = "comfort"
    INDOOR = "indoor"


class HistoryItem(BaseModel):
    type: HistoryItemType
    id: str
    occurred_at: UtcDatetime
    recommendation_id: str | None = None
    action_code: ActionCode | None = None
    title: str | None = None
    response: ActionResponse | None = None
    reason: DifficultReason | None = None
    feeling: ComfortFeeling | None = None
    temperature_c: float | None = None


class HistoryResponse(BaseModel):
    mode: Mode
    items: list[HistoryItem]  # newest first
    next_cursor: str | None = None


# ---------- admin ----------


class AdminLoginIn(BaseModel):
    password: str


# ---------- participation codes ----------


class ParticipationCodeIn(BaseModel):
    """6 letters/digits. Lower case, spaces and hyphens are accepted and normalised."""

    code: str = Field(max_length=32)


class AdminCodeIn(BaseModel):
    """Issue a code. `household` (pseudonym) re-issues for that household; `replaces` swaps an
    unused code. Neither = a new code for a household that has not registered yet."""

    household: str | None = None
    replaces: str | None = None


class AdminCodeRow(BaseModel):
    code_id: str | None
    household: str | None  # pseudonym "H-03"; None = not registered yet
    dong_label: str | None
    status: CodeStatus
    issued_at: UtcDatetime | None
    last_used_at: UtcDatetime | None


class AdminCodeList(BaseModel):
    mode: Mode
    items: list[AdminCodeRow]  # households in registration order, then unused codes


class AdminCodeIssued(BaseModel):
    """The only response that ever carries the full code."""

    code: str
    code_id: str
    household: str | None
    issued_at: UtcDatetime
    # devices of that household signed out by this re-issue (0 for a new code)
    sessions_ended: int = 0


class AdminCount(BaseModel):
    label: str  # e.g. 행정동 display name "행궁동" or "동네 모름"
    count: int


class AdminPeriodStats(BaseModel):
    """QA D2: counts for one Asia/Seoul calendar day [start, now]."""

    start: UtcDatetime  # Asia/Seoul midnight, as UTC
    household_count: int  # households with a (non-superseded) recommendation or answer today
    households_by_dong: list[AdminCount]
    recommendation_count: int  # superseded recommendations are excluded (QA X4)
    action_count: int
    action_by_response: dict[ActionResponse, int]
    difficult_count: int
    difficult_by_reason: dict[DifficultReason, int]  # answers without a reason are not counted
    comfort_count: int
    comfort_by_feeling: dict[ComfortFeeling, int]


class AdminSummary(BaseModel):
    """Top-level counts are cumulative for this mode; `today` is what the 현황 screen shows."""

    mode: Mode  # aggregation only includes rows of this server mode
    household_count: int
    recommendation_count: int  # superseded recommendations are excluded (QA X4)
    action_count: int  # all 실행 응답
    action_by_response: dict[ActionResponse, int]
    difficult_count: int
    comfort_count: int
    comfort_by_feeling: dict[ComfortFeeling, int]
    today: AdminPeriodStats
    generated_at: UtcDatetime


class AdminRecord(BaseModel):
    """One household's latest recommendation today. No name, contact, address or session."""

    household: str  # pseudonym "H-03" (order of registration within this mode)
    dong_label: str | None  # 읍면동 display name; None = 동네 모름
    action_code: ActionCode | None
    response: ActionResponse | None
    reason: DifficultReason | None
    feeling: ComfortFeeling | None
    occurred_at: UtcDatetime  # latest activity on that recommendation


class AdminRecentRecords(BaseModel):
    mode: Mode
    period_start: UtcDatetime
    items: list[AdminRecord]  # newest first


# ---------- demo (exists only when APP_MODE=demo) ----------


class DemoScenarioInfo(BaseModel):
    id: DemoScenario
    label: str
    description: str


class DemoScenarioList(BaseModel):
    current: DemoScenario | None
    items: list[DemoScenarioInfo]


class DemoScenarioSelect(BaseModel):
    scenario: DemoScenario


# ---------- web push (D-031) ----------


class PushConfigOut(BaseModel):
    """알림을 켤 수 있는지와, 켤 때 브라우저가 쓰는 공개 키. 비밀 키는 내려가지 않는다."""

    enabled: bool
    public_key: str | None = None
    subscription_count: int = 0  # 이 가구에 등록된 기기 수
    # 화면 안내문이 설정값과 어긋나지 않도록 발송 기준도 함께 준다 (config/notify_v1.yaml).
    daily_cap: int
    quiet_start: str  # "HH:MM", 한국 시간
    quiet_end: str


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=256)
    auth: str = Field(min_length=1, max_length=64)


class PushSubscriptionIn(BaseModel):
    """브라우저 `PushSubscription.toJSON()` 그대로. 그 밖의 필드는 버린다."""

    endpoint: str = Field(min_length=1, max_length=2048)
    keys: PushKeys


class PushUnsubscribeIn(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2048)


class PushSubscriptionOut(BaseModel):
    subscribed: bool
    subscription_count: int


class PushTestOut(BaseModel):
    delivered: int  # 전달에 성공한 기기 수


# ---------- meta ----------


class MetaOut(BaseModel):
    mode: Mode
    rule_version: str
    region_context_status: str
    demo_scenarios_enabled: bool
