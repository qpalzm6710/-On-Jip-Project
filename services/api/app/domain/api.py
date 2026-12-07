"""Internal API request/response schemas (design 14, P0 paths). Master-owned contract.

The exported OpenAPI document lives at docs/openapi_p0.json (regenerate with
`uv run python scripts/export_openapi.py`).

Error responses use {"error": {"code": ErrorCode, "message": str}} with codes from design 14.2.
"""

from datetime import date
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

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
    IndoorMethod,
    LivingCardCode,
    LivingCardKind,
    Mode,
    Outcome,
    ProviderErrorType,
    Quality,
    Stickiness,
    WindowDirection,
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
# D-038 일조 계산용 층. 0은 반지하. 상한은 입력 실수를 거르는 값이다.
Floor = Annotated[int, Field(ge=0, le=80)]
# D-068: 오입력을 거르는 범위다(판단 기준이 아니다).
BuiltYear = Annotated[int, Field(ge=1950, le=2100)]
BuiltEra = Literal["A", "B", "C", "D", "E"]  # ≤1990 / ≤2000 / ≤2009 / ≤2017 / 2018~


# D-053: 오입력을 거르는 범위다(판단 기준이 아니다).
MeterDay = Annotated[int, Field(ge=1, le=31)]
BillDiscountWon = Annotated[int, Field(ge=0, le=100_000)]
BillWon = Annotated[int, Field(gt=0, le=10_000_000)]
BillSoFarWon = Annotated[int, Field(ge=0, le=10_000_000)]  # 0 = 아직 쓴 요금이 없다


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
    # D-037·D-038 가입 문항. 모두 선택이며 null=모름.
    pays_electricity_separately: YesNoUnknown | None = None  # 전기요금을 따로 내나요
    floor: Floor | None = None  # 0 = 반지하
    window_direction: WindowDirection | None = None
    building_id: str | None = Field(default=None, max_length=40)  # 수원 장안구 시범 건물
    # D-068 건물을 연결하지 않았을 때 실내온도 추정에 쓰는 입력. 모두 선택이며 null=모름.
    # 연결한 건물이 있으면 건물의 사용승인연도·층수가 먼저다.
    built_year: BuiltYear | None = None  # 준공연도
    built_era: BuiltEra | None = None  # 연도는 모르고 고른 연식 구간
    is_top_floor: YesNoUnknown | None = None  # 최상층인가요
    # D-053 요금 계산 입력. 모두 선택이며 null=모름.
    meter_reading_day: MeterDay | None = None  # 검침일
    bill_discount_won: BillDiscountWon | None = None  # 고지서에 찍힌 복지할인 금액(원)
    last_bill_won: BillWon | None = None  # 지난달 전기요금(원)
    monthly_budget_won: BillWon | None = None  # 이번 달 전기요금 목표(원)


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
    pays_electricity_separately: YesNoUnknown | None = None
    floor: Floor | None = None
    window_direction: WindowDirection | None = None
    building_id: str | None = Field(default=None, max_length=40)
    built_year: BuiltYear | None = None
    built_era: BuiltEra | None = None
    is_top_floor: YesNoUnknown | None = None
    meter_reading_day: MeterDay | None = None
    bill_discount_won: BillDiscountWon | None = None
    last_bill_won: BillWon | None = None
    monthly_budget_won: BillWon | None = None
    # D-089: 이번 사용 기간에 지금까지 쓴 전기요금(원). 보내면 서버가 오늘(한국 날짜)을 입력한 날로
    # 함께 적는다. null 이면 지운다. 입력한 날은 서버가 정하므로 받지 않는다.
    bill_so_far_won: BillSoFarWon | None = None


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
    pays_electricity_separately: YesNoUnknown | None = None  # D-037, null=모름
    floor: int | None = None  # D-038, 0 = 반지하
    window_direction: WindowDirection | None = None
    building_id: str | None = None
    built_year: int | None = None  # D-068, null=모름
    built_era: BuiltEra | None = None
    is_top_floor: YesNoUnknown | None = None
    meter_reading_day: int | None = None  # D-053, null=모름
    bill_discount_won: int | None = None
    last_bill_won: int | None = None
    monthly_budget_won: int | None = None
    bill_so_far_won: int | None = None  # D-089, null=입력하지 않음
    bill_so_far_on: date | None = None  # 그 값을 입력한 날(한국 날짜)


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
    sky: float | None = None  # 하늘상태 코드 (1 맑음, 3 구름많음, 4 흐림)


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
    # "manual"(온습도계) | "display"(룸콘·에어컨 표시, D-036) | "demo"
    source: str
    observed_at: UtcDatetime
    entered_at: UtcDatetime
    quality: Quality  # valid | stale
    humidity_pct: float | None = None  # D-029: 실내 상대습도(%). 입력한 가구만 값이 있다
    stickiness: Stickiness | None = None  # D-036: 끈적함 체감. 습도를 대신하지 않는다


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

    등급은 시군 안에서 매긴 상대 등급이다. direction이 "higher_is_worse"면 화면은 '높을수록 더움'을,
    "unconfirmed"면 '기준 확인 중(참고용)' 배지를 함께 보여야 한다(D-045).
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


class LivingCardOut(BaseModel):
    """생활 카드 (D-033). 4단계 권고와 별개인 참고 안내다.

    기준이 확정본에 없는 가정값이므로 화면은 카드마다 '시범 기준'을 밝힌다.
    """

    code: LivingCardCode
    kind: LivingCardKind
    title: str
    message: str
    basis: list[str]  # 무엇을 보고 판단했는지
    # D-035: '했어요'로 실천을 기록할 수 있는 카드인가 (알림성 카드는 false). 포인트는 없다.
    respondable: bool = False
    done_today: bool = False  # 오늘 이미 '했어요'를 눌렀는가


class ComfortBandOut(BaseModel):
    """D-048: 계절별 환기 시작 온도의 근거. 최근 며칠 일평균기온(기상청 ASOS)과 적응형 쾌적 범위."""

    mean_c: float | None  # 최근 7일 일평균기온의 평균
    quality: Quality
    source: str
    station: int | None = None
    first_day: str | None = None
    last_day: str | None = None
    lower_c: float | None = None  # 쾌적 범위 (적용 범위 밖이면 null)
    upper_c: float | None = None
    ventilate_start_c: float  # 실제로 쓴 환기 시작 온도
    adaptive_used: bool  # 고정 기준(26℃)보다 낮춰 썼는가


class TimelineItemOut(BaseModel):
    """홈의 '이어서 할 행동' 한 줄 (D-090). 첫 줄은 지금 할 일이고, 그 뒤가 이어서 할 일이다."""

    at: UtcDatetime | None = None  # 그 행동을 할 시각. 지금 할 일과 지금 함께 할 일은 null
    action_code: ActionCode
    # now: 지금 추천 / secondary_cooling: 판단이 함께 낸 냉방(지금 함께 할 일이라 시각이 없다)
    # forecast_ventilation: 예보로 찾은 환기 좋은 첫 시각(저녁 예고 알림과 같은 기준)
    basis: Literal["now", "secondary_cooling", "forecast_ventilation"]
    temp_c: float | None = None  # 그 시각의 예보 기온(℃)
    muggy: bool = False  # 환기는 되지만 바깥 공기가 조금 습하다


class HomeResponse(BaseModel):
    mode: Mode
    household: HouseholdOut
    status_sentence: str
    data_status: DataStatus
    recommendation: RecommendationOut
    outdoor: OutdoorOut
    indoor: IndoorOut | None
    region_context: RegionContextOut
    # D-048: 계절별 환기 시작 온도의 근거. 자료가 없거나 이 동네에 지점이 없으면 null.
    comfort_band: ComfortBandOut | None = None
    # D-051: 추정 실내 열환경 수준. 추정 온도 숫자는 싣지 않는다. 기능이 꺼져 있으면 null.
    indoor_thermal: "IndoorThermalOut | None" = None
    notices: list[Notice]
    rule_version: str
    my_responses: MyResponses  # this household's answers to the current recommendation
    # D-033: 생활 카드. 낼 것이 없거나 위험 구간이면 빈 목록.
    living_cards: list[LivingCardOut] = []
    living_version: str | None = None
    # D-037: 4단계 안전 안내 중에만 붙는 제도 안내(경기 기후보험 청구). 아니면 null.
    safety_benefit: "BenefitOut | None" = None
    # D-090: 지금 할 일 → 이어서 할 일. 이어서 할 일이 없으면 빈 목록이다.
    timeline: list[TimelineItemOut] = []
    demo_scenario: DemoScenario | None = None  # demo mode only, always null in live
    generated_at: UtcDatetime


# ---------- indoor ----------


class IndoorIn(BaseModel):
    temperature_c: float = Field(ge=-10, le=50)
    # D-029: 온습도계가 있는 가구만 입력. 0은 관측될 수 없는 값이라 받지 않는다
    humidity_pct: float | None = Field(default=None, gt=0, le=100)
    # D-036: 어디서 읽은 온도인가. 룸콘·에어컨 표시값은 습도 없이 온도만 받는다.
    method: IndoorMethod = IndoorMethod.THERMOMETER
    stickiness: Stickiness | None = None  # 끈적함 체감 (선택)
    observed_at: UtcDatetime | None = None  # default: now
    location: str | None = Field(default=None, max_length=32)


class IndoorCreated(BaseModel):
    observation_id: str
    temperature_c: float
    humidity_pct: float | None = None
    stickiness: Stickiness | None = None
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


class LivingCardDoneOut(BaseModel):
    """생활 카드 '했어요' 기록 (D-035). 실천률 집계용이며 포인트가 아니다."""

    code: LivingCardCode
    already_done: bool  # 오늘 이미 기록돼 있었는가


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


# ---------- indoor thermal level (D-051, F-013) ----------


class ThermalLevel(StrEnum):
    LOW = "low"
    MID = "mid"
    HIGH = "high"


class ThermalPeriodOut(BaseModel):
    # 경계는 rules_v0.yaml 의 indoor_estimate.day_periods (오전 5~11시·오후 12~17시·저녁 18~23시)
    key: Literal["morning", "afternoon", "evening"]
    level: ThermalLevel | None = None  # 그 시간대에서 가장 높은 수준
    # D-058: 그날 안에서의 상대 수준(그날 최저~최고를 셋으로 나눈 위치).
    # 표시용이며 판단에 쓰지 않는다.
    relative: ThermalLevel | None = None


class IndoorThermalOut(BaseModel):
    """EnergyPlus 예측식으로 추정한 집 안 열환경 수준. 추정 온도는 숫자로 내보내지 않는다."""

    valid: bool
    model_version: str
    scenario: str  # 추정이 가정한 생활 조건 (예: NOAC_NIGHTVENT = 냉방 없음·밤에 창 열기)
    current: ThermalLevel | None = None
    # 계산하지 못한 사유: OUT_OF_SEASON | INSUFFICIENT_HISTORY | UNSUPPORTED_BUILDING |
    # INPUT_MISSING | UNSUPPORTED_REGION
    reason: str | None = None
    inputs_used: list[str] = Field(default_factory=list)
    # 이 추정이 지금 안내(환기·열기 차단)에 쓰였는가. 직접 입력한 집 안 온도가 있으면 false다.
    used_for_advice: bool = False
    # D-055: 시연용 예시인가. true 면 화면에 '예시 데이터'를 반드시 붙인다.
    # 시연은 2026년 8월 폭염 기간의 기상으로 계산하며, 가구 정보가 모자라면 예시 집 조건을 쓴다.
    sample: bool = False
    # 시간대별 수준. 지금은 시연에서만 채운다(운영은 예보 연결 뒤).
    periods: list[ThermalPeriodOut] = Field(default_factory=list)
    # D-058: 지금이 그날 안에서 어느 정도인가, 그날 가장 더운 시간대는 언제인가.
    # 계산할 수 없으면 null.
    current_relative: ThermalLevel | None = None
    peak_period: Literal["morning", "afternoon", "evening"] | None = None
    # D-063: 추정으로는 집 안이 더울 수 있는데 직접 잰 온도가 없다. 화면은 냉방을 권하지 않고
    # "온도계로 한 번 재 주세요"만 띄운다(추정으로 냉방·위험을 판단하지 않는다).
    measure_suggested: bool = False
    # D-068: 추정에 쓴 준공연도의 출처. building = 연결한 건물의 사용승인연도, entered = 직접 입력.
    year_source: Literal["building", "entered"] | None = None


# ---------- tariff plan (D-053) ----------


class TariffPlanOut(BaseModel):
    """이번 사용 기간의 요금 계산 기준과, 목표 금액으로 쓸 수 있는 사용량.

    검침값을 받지 않으므로 '이번 달에 지금까지 쓴 요금'은 계산하지 않는다(값을 지어내지 않는다).
    모든 금액·사용량은 입력값과 요금표로 계산한 추정이다.
    """

    tariff_source: str
    tariff_effective_from: str
    period_start: date  # 오늘이 들어 있는 사용 기간 (한국 날짜)
    period_end: date
    period_basis: Literal["meter_day", "calendar_month"]  # 검침일을 모르면 달력의 한 달
    prorated: bool  # 하계(7~8월)와 그 밖의 달에 걸쳐 일수 비율로 나눠 계산했는가
    contract_type: TariffContract
    contract_basis: Literal["household", "assumed"]
    discount_won: int  # 계산에 넣은 복지할인 금액 (입력하지 않았으면 0)
    # 지난달 사용량: 직접 입력한 kWh 가 먼저, 없으면 지난달 요금에서 거꾸로 계산한 값
    last_usage_kwh: float | None = None
    last_usage_basis: Literal["entered_kwh", "from_bill"] | None = None
    # 이번 달 목표 금액으로 쓸 수 있는 사용량
    budget_won: int | None = None
    budget_kwh: float | None = None
    budget_too_low: bool = False  # 목표가 기본요금보다 적어 계산할 수 없다
    # 지난달 사용량과의 차이. 양수면 지난달보다 더 쓸 수 있고, 음수면 줄여야 한다.
    delta_kwh: float | None = None
    # 그 차이를 냉방 시간으로 바꾼 값. 에어컨 소비전력을 입력한 가구에만 준다.
    delta_cooling_hours: float | None = None
    delta_cooling_hours_per_day: float | None = None
    # D-089: 오늘 써도 되는 전기요금(하루 몫). 목표가 없으면 모두 null 이다.
    days_total: int  # 이번 사용 기간의 일수
    days_left: int  # 오늘을 포함해 남은 일수
    # 이번 사용 기간 안에 사용자가 입력한 '지금까지 쓴 요금'과 입력한 날.
    # 지난 기간에 입력한 값은 싣지 않는다.
    bill_so_far_won: int | None = None
    bill_so_far_on: date | None = None
    # so_far: (목표 − 지금까지 쓴 요금) ÷ (입력한 날부터 기간 끝까지의 일수)
    # even:   목표 ÷ 기간 일수 (지금까지 쓴 요금을 모를 때. 매일 같은 값이다)
    daily_allowance_won: int | None = None
    daily_allowance_basis: Literal["so_far", "even"] | None = None
    daily_allowance_days: int | None = None  # 나눈 일수
    over_budget: bool = False  # 입력한 '지금까지 쓴 요금'이 이미 목표 이상이다(하루 몫은 0)


# ---------- household preferences (D-052) ----------


class NotifyPrefsOut(BaseModel):
    safety: Literal[True] = True  # [4단계] 안전 알림은 끌 수 없다
    recommendation: bool  # 행동 권고(환기·열기 차단·창문 닫기·냉방)
    living: bool  # 생활 카드(빨래·열대야 등)
    outfit: bool = False  # F-013: 아침 옷차림 알림(참고용). 가구가 켜야 보낸다


class QuietPrefsOut(BaseModel):
    enabled: bool
    start: str  # "HH:MM" 한국 시간. 가구가 정하지 않았으면 기본값
    end: str
    is_default: bool  # 시작·끝이 서비스 기본값 그대로인가
    # D-078: 서비스 기본값(config/notify_v1.yaml). 화면의 '기본값으로 되돌리기' 안내에 쓴다.
    default_start: str
    default_end: str


class VentSuggestionOut(BaseModel):
    """체감 응답을 근거로 한 조정 제안. 가구가 수락해야 바뀐다."""

    suggested_c: float
    direction: Literal["lower", "raise"]
    # 근거: 최근 window_days 일, from_c 이상 to_c 미만의 집 안 온도에서 남긴 체감 answers 건 중
    # matching 건이 같은 방향이었다(lower = '더워요', raise = '괜찮아요·추워요').
    window_days: int
    from_c: float
    to_c: float
    answers: int
    matching: int
    days: int = 0  # D-064: 그 체감이 모인 서로 다른 날 수


class VentStartPrefsOut(BaseModel):
    value_c: float  # 지금 쓰는 값(고르지 않았으면 추천값)
    recommended_c: float
    is_default: bool
    min_c: float
    max_c: float
    step_c: float
    suggestion: VentSuggestionOut | None = None


class OutfitPushOut(BaseModel):
    """F-013: 옷차림 알림을 보내는 시간대("HH:MM" 한국 시간). 이 사이에 하루 한 번 보낸다."""

    window_start: str
    window_end: str


class PreferencesOut(BaseModel):
    notify: NotifyPrefsOut
    quiet: QuietPrefsOut
    vent_start: VentStartPrefsOut | None  # 환기 시작 온도를 고를 수 없는 설정이면 null
    # F-013: 옷차림 알림을 쓸 수 없는 설정이면 null.
    # 화면은 null 이면 켜고 끄는 항목을 보이지 않는다.
    outfit_push: OutfitPushOut | None = None


ClockText = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class PreferencesPatch(BaseModel):
    """보낸 항목만 바꾼다.

    quiet_start·quiet_end·vent_start_c 의 null 은 '기본값으로 되돌리기'다.
    """

    model_config = ConfigDict(extra="forbid")

    notify_recommendation: bool | None = None
    notify_living: bool | None = None
    notify_outfit: bool | None = None
    quiet_enabled: bool | None = None
    quiet_start: ClockText | None = None
    quiet_end: ClockText | None = None
    vent_start_c: float | None = None
    # vent_start_c 를 제안대로 바꾸는 경우 true.
    # 서버가 지금의 제안과 같은지 확인하고 근거를 기록한다.
    accept_suggestion: bool = False


# ---------- accounts and consent (D-050) ----------


class AccountIn(BaseModel):
    """회원가입·로그인. 아이디는 영문 소문자·숫자·밑줄 4~20자, 비밀번호는 8~72자."""

    login_id: str = Field(max_length=32)
    password: str = Field(min_length=1, max_length=72)


class LoginIn(AccountIn):
    """로그인. remember(로그인 유지, D-088): true(기본)면 SESSION_TTL_S(30일) 동안 유지하고,
    false 면 브라우저를 닫을 때 사라지는 세션 쿠키로 심는다."""

    remember: bool = True


class AccountPatchIn(BaseModel):
    """계정에 남기는 표시(D-088). 지금은 가이드(투어)를 봤다는 표시 하나다.
    한 번 남기면 되돌리지 않으므로 true 만 받는다."""

    model_config = ConfigDict(extra="forbid")

    tour_seen: Literal[True]


class SignUpIn(AccountIn):
    """회원가입. 이메일은 비밀번호를 잊었을 때 재설정 안내를 보내는 데만 쓴다 (D-059)."""

    email: str = Field(max_length=254)
    # D-066: "만 14세 이상입니다" 확인. true 가 아니면 가입을 받지 않는다
    # (개인정보 보호법 제22조의2).
    # 자기 신고이므로 거짓 확인은 막지 못한다.
    age_over_14: bool = False


class EmailChangeIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=72)  # 본인 확인용 현재 비밀번호


class PasswordResetRequestIn(BaseModel):
    login_id: str = Field(max_length=32)
    email: str = Field(max_length=254)


class PasswordResetConfirmIn(BaseModel):
    token: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=72)


class AccountDeleteIn(BaseModel):
    password: str = Field(min_length=1, max_length=72)  # 본인 확인용 현재 비밀번호


class ConsentKind(StrEnum):
    PRIVACY = "privacy"  # 개인정보 수집·이용
    NOTIFY = "notify"  # 알림 수신


class ConsentIn(BaseModel):
    kind: ConsentKind
    version: str = Field(min_length=1, max_length=32)  # 동의한 문구의 버전
    agreed: bool  # false = 철회(또는 받지 않음)


class ConsentOut(BaseModel):
    kind: ConsentKind
    version: str
    agreed: bool
    created_at: UtcDatetime  # 화면의 "○월 ○일 동의/철회하셨습니다"에 쓴다


class AccountOut(BaseModel):
    login_id: str
    has_household: bool
    email_masked: str | None = None  # 가린 이메일(예: hy***@example.com). 없으면 null
    # D-088: 가이드(투어)를 끝냈거나 건너뛴 시각. 본 적이 없으면 null.
    # 기기가 아니라 계정에 남겨, 다른 기기에서 다시 뜨지 않게 한다.
    tour_seen_at: UtcDatetime | None = None
    consents: list[ConsentOut]  # 종류별 가장 최근 기록. 없으면 그 종류는 빠진다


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
    living_done_count: int  # D-043: 생활 카드 '했어요' (카드별 하루 한 번)
    living_done_by_card: dict[LivingCardCode, int]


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
    living_done_count: int  # D-043
    living_done_by_card: dict[LivingCardCode, int]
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


class DemoNotifyOut(BaseModel):
    """D-094: 시연 장면의 알림을 기다리지 않고 바로 보낸 결과. demo 전용.

    title·body 는 기기로 보낸(또는 보냈을) 알림 문구 그대로다. 알림을 켜지 않은 기기에서는
    화면이 이 문구를 '알림 미리보기'로 보여 준다.
    """

    # recommendation: 지금 할 일 / safety: [4단계] 안전 / measure: 온도 재기 요청
    # none: 알릴 것이 없음
    kind: Literal["recommendation", "safety", "measure", "none"]
    title: str | None = None
    body: str | None = None
    delivered: int = 0  # 이번 호출로 전달에 성공한 기기 수
    # 같은 안내를 이미 보냈다(다시 보내지 않았다).
    already_sent: bool = False


# ---------- web push (D-031) ----------


class PushConfigOut(BaseModel):
    """알림을 켤 수 있는지와, 켤 때 브라우저가 쓰는 공개 키. 비밀 키는 내려가지 않는다."""

    enabled: bool
    public_key: str | None = None
    subscription_count: int = 0  # 이 가구에 등록된 기기 수
    # 화면 안내문이 설정값과 어긋나지 않도록 발송 기준도 함께 준다 (config/notify_v1.yaml).
    daily_cap: int
    # D-078: 이 가구에 실제로 적용되는 방해 금지 시간(가구가 바꿨으면 그 값). "HH:MM", 한국 시간.
    quiet_enabled: bool = True
    quiet_start: str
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
    # 시연용 고정 시각(DEMO_NOW). 설정하지 않았거나 live 면 null. 화면이 이 시각을 "현재"로 쓴다.
    demo_now: UtcDatetime | None = None
    # D-069: 비밀번호 재설정 메일을 보낼 수 있는가(메일 발송 수단이 연결됐는가).
    # 서비스 전체의 상태라 특정 계정이 있는지는 드러나지 않는다.
    password_reset_available: bool = False
    # D-072: 지금 동의서의 version. 화면은 이 기기에 남은 동의 version 과 다르면
    # 시작 화면에서 다시 받는다.
    consent_version: str | None = None


# ---------- benefits (D-037) ----------


class BenefitLink(BaseModel):
    label: str
    url: str


class BenefitOut(BaseModel):
    """경기도민이 이미 받을 수 있는 제도 한 가지. 온집이 지급하는 혜택이 아니다."""

    code: str
    title: str
    summary: str
    details: list[str]
    contact: str  # 대상 여부는 여기에 물어본다
    links: list[BenefitLink]
    show_until: date  # 이 정보를 다시 확인해야 하는 날
    safety_notice: str | None = None


class BenefitsOut(BaseModel):
    benefits_version: str
    checked_at: date  # 조사일
    lead: str
    # 전기요금을 따로 내는지 답하지 않아 숨긴 항목이 있는가 (설정에서 답하면 보인다)
    hidden_for_unanswered: bool
    items: list[BenefitOut]


# ---------- sunlight (D-038) ----------


class BuildingOut(BaseModel):
    building_id: str
    dong: str | None
    name: str | None
    floors: int | None
    height_m: float | None  # 기록된 높이. 기록이 0이면 null
    approval_year: int | None


class BuildingLookupIn(BaseModel):
    """가입 때 한 번, 지금 위치로 우리 건물 후보를 찾는다. 위치는 저장하지 않는다."""

    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class BuildingLookupOut(BaseModel):
    pilot_area: str  # 건물 자료가 있는 시범 범위
    items: list[BuildingOut]  # 이 점을 품은 건물 먼저, 그다음 가까운 순


class BuildingDongsOut(BaseModel):
    pilot_area: str
    dongs: list[str]


class SunIntervalOut(BaseModel):
    start: UtcDatetime
    end: UtcDatetime


class SunDayOut(BaseModel):
    key: str
    label: str  # 동지 / 하지
    day: date
    facing_min: int  # 주변 건물이 없다면 창 앞에 해가 있는 시간(분)
    sunny_min: int  # 주변 건물 그림자를 넣고도 해가 드는 시간(분)
    uncertain_min: int  # 높이를 모르는 건물 때문에 판단하지 못한 시간(분)
    estimated: bool  # 층수로 추정한 건물 높이가 결과를 갈랐는가
    intervals: list[SunIntervalOut]
    # D-047: 가림 없는 창 대비 해가 드는 비율(%). sunny_min ÷ (facing_min − uncertain_min).
    # 판단하지 못한 시간은 빼고 센다. 나눌 시간이 없으면 null.
    open_ratio_pct: int | None = None


class SunlightOut(BaseModel):
    """맑은 날 건물 그림자만 본 우리 집 창 일조 (수원 장안구 시범)."""

    status: Literal["ready", "needs_input", "not_available"]
    # D-047: 계산에 쓴 창 방향(°, 북 0·동 90). 건물 외곽선의 실제 벽 방향으로 고친 값이다.
    window_azimuth_deg: float | None = None
    window_azimuth_corrected: bool = False  # 입력 8방위와 다른 실제 벽 방향을 썼는가
    # needs_input 일 때 무엇을 더 알려 줘야 하는가: building | floor | window_direction
    missing: list[str] = []
    sunlight_version: str | None = None
    building: BuildingOut | None = None
    floor: int | None = None
    window_direction: WindowDirection | None = None
    days: list[SunDayOut] = []


# ---------- admin anonymized thermal insights (정책 기초 데이터 환류 구조) ----------


class AdminThermalBucket(BaseModel):
    """익명화된 주거유형·준공연대별 체감 응답 집계(개인·가구 식별자 없음)."""

    housing_type: str
    built_era: str
    household_count: int
    comfort_count: int
    hot_count: int
    ok_count: int
    cold_count: int
    hot_rate: float | None = None


class AdminThermalInsights(BaseModel):
    """주거유형·준공연대별 실내 체감 더위 익명 집계 (시범/정책 참고용)."""

    mode: Mode
    total_comfort_count: int
    min_households: int  # 이보다 가구가 적은 묶음은 숨긴다(D-077)
    suppressed_bucket_count: int = 0
    buckets: list[AdminThermalBucket]
    policy_note: str
    generated_at: UtcDatetime


# HomeResponse.safety_benefit refers to BenefitOut, defined below it.
HomeResponse.model_rebuild()
