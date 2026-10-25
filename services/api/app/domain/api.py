"""Internal API request/response schemas (design 14, P0 paths). Master-owned contract.

The exported OpenAPI document lives at docs/openapi_p0.json (regenerate with
`uv run python scripts/export_openapi.py`).

Error responses use {"error": {"code": ErrorCode, "message": str}} with codes from design 14.2.
"""

from enum import StrEnum

from pydantic import BaseModel, Field

from .enums import (
    ActionCode,
    ActionResponse,
    ComfortFeeling,
    DataStatus,
    DemoScenario,
    DifficultReason,
    EnvKey,
    HeatingType,
    HousingType,
    Mode,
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


class HouseholdIn(BaseModel):
    """POST /api/v1/households. dong_code=None means 모름. All fields accept 'unknown'."""

    dong_code: str | None = Field(default=None, description="From /api/v1/regions only; null=모름")
    has_cooling: YesNoUnknown = YesNoUnknown.UNKNOWN
    heating_type: HeatingType = HeatingType.UNKNOWN
    housing_type: HousingType = HousingType.UNKNOWN


class HouseholdPatch(BaseModel):
    """PATCH /api/v1/households/current. Omitted fields unchanged; explicit null dong_code=모름."""

    dong_code: str | None = None
    has_cooling: YesNoUnknown | None = None
    heating_type: HeatingType | None = None
    housing_type: HousingType | None = None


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


class OutdoorOut(BaseModel):
    values: dict[EnvKey, EnvValueOut]  # every key present; missing values have value=null
    station: StationOut | None
    grid: dict[str, int] | None  # {"nx":..,"ny":..}
    errors: list[ProviderErrorOut]


class IndoorOut(BaseModel):
    """Present only when an effective indoor reading exists; otherwise HomeResponse.indoor=null."""

    observation_id: str | None
    temperature_c: float
    source: str  # "manual" | "demo"
    observed_at: UtcDatetime
    entered_at: UtcDatetime
    quality: Quality  # valid | stale


class RecommendationOut(BaseModel):
    recommendation_id: str
    mode: Mode
    action_code: ActionCode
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
    ALERTS_NOT_CONNECTED = "ALERTS_NOT_CONNECTED"  # 특보 미연결 안내
    DEV_RULES = "DEV_RULES"  # "개발용 규칙"
    DEMO_DATA = "DEMO_DATA"  # "시연 데이터"
    REGION_UNKNOWN = "REGION_UNKNOWN"  # 행정동 미선택 → 외기 자료 없음
    REGION_CONTEXT_PENDING = "REGION_CONTEXT_PENDING"  # "지역 열환경 자료 준비 중"
    REGION_CONTEXT_UNCONFIRMED = "REGION_CONTEXT_UNCONFIRMED"  # "해석 확인 중"
    PROVIDER_KEY_PENDING = "PROVIDER_KEY_PENDING"  # 키 미활성/미설정


class Notice(BaseModel):
    code: NoticeCode
    message: str


class RegionContextOut(BaseModel):
    status: str  # "완료" | "다운로드 파일로 대체" | "외부 승인 대기" | "자료 미확보"
    indicator: str | None = None
    value: float | None = None
    unit: str | None = None
    base_year: str | None = None
    direction: str | None = None
    source: str | None = None
    display_text: str  # e.g. "지역 열환경 자료 준비 중"


class MyResponses(BaseModel):
    action: ActionResponse | None = None
    action_reason: DifficultReason | None = None
    comfort: ComfortFeeling | None = None


class HomeResponse(BaseModel):
    mode: Mode
    household: HouseholdOut
    status_sentence: str
    data_status: DataStatus
    recommendation: RecommendationOut
    outdoor: OutdoorOut
    indoor: IndoorOut | None
    region_context: RegionContextOut
    notices: list[Notice]
    rule_version: str
    my_responses: MyResponses  # this household's answers to the current recommendation
    demo_scenario: DemoScenario | None = None  # demo mode only, always null in live
    generated_at: UtcDatetime


# ---------- indoor ----------


class IndoorIn(BaseModel):
    temperature_c: float = Field(ge=-10, le=50)
    observed_at: UtcDatetime | None = None  # default: now
    location: str | None = Field(default=None, max_length=32)


class IndoorCreated(BaseModel):
    observation_id: str
    temperature_c: float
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


class AdminSummary(BaseModel):
    mode: Mode  # aggregation only includes rows of this server mode
    household_count: int
    recommendation_count: int
    action_count: int  # all 실행 응답
    action_by_response: dict[ActionResponse, int]
    difficult_count: int
    comfort_count: int
    comfort_by_feeling: dict[ComfortFeeling, int]
    generated_at: UtcDatetime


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


# ---------- meta ----------


class MetaOut(BaseModel):
    mode: Mode
    rule_version: str
    region_context_status: str
    demo_scenarios_enabled: bool
