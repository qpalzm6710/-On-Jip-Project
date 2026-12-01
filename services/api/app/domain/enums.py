"""Enumerations shared across the On-Jip P0 backend. Master-owned contract."""

from enum import StrEnum


class Mode(StrEnum):
    DEMO = "demo"
    LIVE = "live"


class Quality(StrEnum):
    VALID = "valid"
    STALE = "stale"
    MISSING = "missing"
    SUSPECT = "suspect"
    IMPUTED = "imputed"


class EnvKey(StrEnum):
    """Canonical outdoor value keys. Provider-specific names map onto these."""

    TEMP_C = "temp_c"  # KMA T1H
    HUMIDITY_PCT = "humidity_pct"  # KMA REH
    PTY = "pty"  # KMA PTY precipitation type code (0 = none)
    WIND_MS = "wind_ms"  # KMA WSD
    PM10 = "pm10"  # AirKorea pm10Value
    PM25 = "pm25"  # AirKorea pm25Value
    PM10_GRADE = "pm10_grade"  # AirKorea grade field, see DECISIONS.md
    PM25_GRADE = "pm25_grade"


WEATHER_KEYS = (EnvKey.TEMP_C, EnvKey.HUMIDITY_PCT, EnvKey.PTY, EnvKey.WIND_MS)
AIR_KEYS = (EnvKey.PM10, EnvKey.PM25, EnvKey.PM10_GRADE, EnvKey.PM25_GRADE)


class ActionCode(StrEnum):
    """Design doc 7.2, subset used in P0."""

    VENTILATE = "VENTILATE"  # [1단계] 창문 환기 골든타임
    BLOCK_HEAT = "BLOCK_HEAT"  # [2단계] 열기 유입 사전 차단 (창문 닫고 커튼)
    CLOSE_WINDOW = "CLOSE_WINDOW"  # 비·미세먼지·강풍으로 환기 차단
    USE_COOLING = "USE_COOLING"  # [3·4단계] 필수 냉방 가동
    # D-046: 더 이상 만들지 않는다. 그 전에 저장된 권고·응답을 읽기 위해서만 남긴다.
    GO_SHELTER = "GO_SHELTER"
    # D-046: 냉방기가 '있어요'가 아닌 가구의 더위 안내. 냉방·쉼터를 말하지 않고 안전 수칙만 준다.
    HEAT_WARNING = "HEAT_WARNING"
    USE_HEATING = "USE_HEATING"  # 동절기: 확장 기능(Phase 2), 체감 응답으로만 안내
    CHECK_COMFORT = "CHECK_COMFORT"
    KEEP_SETTING = "KEEP_SETTING"
    HOLD_DATA_MISSING = "HOLD_DATA_MISSING"  # QA X1: required data missing/stale -> held


ADVICE_ACTIONS = (
    ActionCode.VENTILATE,
    ActionCode.BLOCK_HEAT,
    ActionCode.CLOSE_WINDOW,
    ActionCode.USE_COOLING,
    ActionCode.GO_SHELTER,  # D-046: 지난 기록용
    ActionCode.HEAT_WARNING,
    ActionCode.USE_HEATING,
)


class Outcome(StrEnum):
    """QA X1: the three kinds of rule result."""

    ADVICE = "advice"  # 권고 있음 (응답 버튼 표시)
    HOLD = "hold"  # 필요한 자료가 없어 보류
    NO_MATCH = "no_match"  # 조건에 맞는 권고 없음


class CodeStatus(StrEnum):
    """Admin view of a participation code slot."""

    UNUSED = "unused"  # issued, nobody has registered with it yet
    ACTIVE = "active"  # linked to a household
    NONE = "none"  # household without a working code (e.g. registered before codes)


class RecommendationStatus(StrEnum):
    ACTIVE = "active"
    SUPERSEDED = "superseded"  # QA X4: replaced before valid_until without any response


class ReasonCode(StrEnum):
    DEMO_HEAT_ALERT = "DEMO_HEAT_ALERT"
    DEMO_COLD_ALERT = "DEMO_COLD_ALERT"
    PRECIPITATION = "PRECIPITATION"
    AIR_QUALITY_BAD = "AIR_QUALITY_BAD"
    STRONG_WIND = "STRONG_WIND"
    OUTDOOR_COOLER = "OUTDOOR_COOLER"
    INDOOR_STATE_UNKNOWN = "INDOOR_STATE_UNKNOWN"
    INDOOR_STALE = "INDOOR_STALE"
    REQUIRED_DATA_MISSING = "REQUIRED_DATA_MISSING"
    REQUIRED_DATA_STALE = "REQUIRED_DATA_STALE"
    REGION_UNKNOWN = "REGION_UNKNOWN"
    NO_CONDITION_MATCHED = "NO_CONDITION_MATCHED"
    # QA X1: which data caused a hold
    WEATHER_DATA_MISSING = "WEATHER_DATA_MISSING"
    WEATHER_DATA_STALE = "WEATHER_DATA_STALE"
    AIR_DATA_MISSING = "AIR_DATA_MISSING"
    AIR_DATA_STALE = "AIR_DATA_STALE"
    # rules v1.0 (D-024): 하절기 4단계 행동 판단 기준
    INDOOR_TOO_COOL_TO_VENT = "INDOOR_TOO_COOL_TO_VENT"  # 실내가 환기 하한보다 선선함
    OUTDOOR_HUMID = (
        "OUTDOOR_HUMID"  # 외기 습도가 환기 상한 이상, 또는 외기 이슬점이 실내보다 낮지 않음(D-029)
    )
    # D-036: 집 안 습도를 몰라 이슬점 비교를 할 수 없어 창문 환기 판단을 보류함
    INDOOR_HUMIDITY_UNKNOWN = "INDOOR_HUMIDITY_UNKNOWN"
    # D-051: 직접 입력한 집 안 온도가 없어 예측식의 추정값으로 판단했다 (환기·열기 차단만)
    INDOOR_ESTIMATED = "INDOOR_ESTIMATED"
    # D-065: 바깥 이슬점이 '환기 좋음' 기준과 상한 사이다. 환기는 권하되 꿉꿉할 수 있다고 알린다.
    OUTDOOR_MUGGY = "OUTDOOR_MUGGY"
    HEAT_INGRESS = "HEAT_INGRESS"  # [2단계] 바깥이 더 더워 열기가 들어옴
    COOLING_REQUIRED = "COOLING_REQUIRED"  # [3단계] 환기 불가 + 주의 임계선 도달
    HEAT_RISK_GUARDRAIL = "HEAT_RISK_GUARDRAIL"  # [4단계] 위험 임계선 도달
    # QA X1: comfort_based_hvac — follows the resident's answer, no temperature threshold
    COMFORT_HOT = "COMFORT_HOT"
    COMFORT_COLD = "COMFORT_COLD"
    COOLING_UNAVAILABLE = "COOLING_UNAVAILABLE"  # has_cooling is no/unknown
    HEATING_UNCONFIRMED = "HEATING_UNCONFIRMED"  # heating_type is unknown


class DataStatus(StrEnum):
    OK = "ok"  # every outdoor value valid
    PARTIAL = "partial"  # some values missing/stale/suspect
    INSUFFICIENT = "insufficient"  # no usable outdoor values (or region unknown)


class ActionResponse(StrEnum):
    DONE = "done"  # 했어요
    DIFFICULT = "difficult"  # 하기 어려워요
    LATER = "later"  # 나중에


class DifficultReason(StrEnum):
    """Optional (design 19.6)."""

    NO_DEVICE = "no_device"  # 냉방기가 없어요
    COST_CONCERN = "cost_concern"
    WINDOW_HARD = "window_hard"  # 창문을 열기(닫기) 어려워요
    DEVICE_BROKEN = "device_broken"  # 냉방기가 고장 났어요 (QA X6)
    HEATING_UNAVAILABLE = "heating_unavailable"  # 난방이 안 돼요 (QA X6)
    OTHER = "other"  # 다른 이유가 있어요 (QA X6)


class ComfortFeeling(StrEnum):
    HOT = "hot"  # 더워요
    OK = "ok"  # 딱 좋아요
    COLD = "cold"  # 추워요


class IndoorMethod(StrEnum):
    """집 안 온도를 어디서 읽었나 (D-036)."""

    THERMOMETER = "thermometer"  # 온(습)도계. 저장 source="manual"
    DISPLAY = "display"  # 난방 룸콘·에어컨 표시 온도. 저장 source="display"


class Stickiness(StrEnum):
    """끈적함 체감 (D-036). 습도를 대신하지 않는다. 기록과 화면 표시에만 쓴다."""

    DRY = "dry"  # 보송해요
    OK = "ok"  # 보통이에요
    STICKY = "sticky"  # 끈적해요


class WindowDirection(StrEnum):
    """우리 집 큰 창이 향한 방향 (D-038)."""

    N = "N"
    NE = "NE"
    E = "E"
    SE = "SE"
    S = "S"
    SW = "SW"
    W = "W"
    NW = "NW"


class YesNoUnknown(StrEnum):
    YES = "yes"
    NO = "no"
    UNKNOWN = "unknown"


class HeatingType(StrEnum):
    INDIVIDUAL_GAS = "individual_gas"  # 개별난방(가스보일러)
    DISTRICT = "district"  # 지역난방
    CENTRAL = "central"  # 중앙난방
    ELECTRIC = "electric"  # 전기 난방기기
    OTHER = "other"
    UNKNOWN = "unknown"


class HousingType(StrEnum):
    APARTMENT = "apartment"
    ROW_MULTIPLEX = "row_multiplex"  # 연립·다세대
    DETACHED = "detached"  # 단독주택
    OFFICETEL = "officetel"
    OTHER = "other"
    UNKNOWN = "unknown"


class ProviderErrorType(StrEnum):
    """Classified provider failure. Only KEY_INACTIVE may be reported as 외부 대기."""

    NOT_CONFIGURED = "not_configured"  # no key in env
    KEY_INACTIVE = "key_inactive"  # e.g. SERVICE_KEY_IS_NOT_REGISTERED_ERROR (30)
    ACCESS_DENIED = "access_denied"  # e.g. SERVICE_ACCESS_DENIED_ERROR (20)
    QUOTA_EXCEEDED = "quota_exceeded"  # e.g. LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR
    BAD_REQUEST = "bad_request"  # invalid/missing params -> code bug, not 외부 대기
    NO_DATA = "no_data"  # NODATA_ERROR / empty items
    STATION_NOT_FOUND = "station_not_found"  # QA E2: no nearby station for this dong
    UPSTREAM_UNAVAILABLE = "upstream_unavailable"  # timeouts, 5xx, DB/HTTP errors upstream
    PARSE_ERROR = "parse_error"  # unexpected body -> code bug, not 외부 대기
    UNKNOWN = "unknown"


class DemoScenario(StrEnum):
    """Design 19.3 demo scenarios + 4단계 시연 시나리오 (D-027).

    block_heat / cooling_required / heat_guardrail 는 플래그 없이
    실제 4단계 엔진을 그대로 거친다. heat_alert / cold_alert 는 종전 플래그 경로다.
    """

    VENTILATE_OK = "ventilate_ok"  # [1단계] 창문 환기 골든타임
    BLOCK_HEAT = "block_heat"  # [2단계] 열기 유입 사전 차단
    COOLING_REQUIRED = "cooling_required"  # [3단계] 필수 냉방 가동
    HEAT_GUARDRAIL = "heat_guardrail"  # [4단계] 폭염 안전 가드레일
    RAIN_BLOCK = "rain_block"  # 강수 단독
    DUST_BLOCK = "dust_block"  # 미세먼지 단독
    HEAT_ALERT = "heat_alert"
    COLD_ALERT = "cold_alert"
    NO_INDOOR = "no_indoor"
    # 생활 카드 시연 장면 (D-041). 4단계 엔진과 생활 카드 판단을 그대로 거친다.
    LAUNDRY_OK = "laundry_ok"  # 빨래 널기 좋은 날
    LAUNDRY_RAIN = "laundry_rain"  # 비 예보가 있는 날
    TROPICAL_NIGHT = "tropical_night"  # 밤새 식지 않는 밤
    NIGHT_VENT_LATER = "night_vent_later"  # 곧 시원해지는 밤
    HUMID_DAY = "humid_day"  # 눅눅한 날 (제습)
    WINTER_CONDENSATION = "winter_condensation"  # 겨울 결로
    # D-055: 집 안 온도를 입력하지 않은 가구에 추정 실내온도로 환기를 권하는 장면
    ESTIMATE_NIGHT = "estimate_night"


class LivingCardKind(StrEnum):
    """생활 카드의 종류 (D-033). 4단계 권고(ActionCode)와 별개다."""

    LAUNDRY = "laundry"
    NIGHT = "night"
    DEHUMIDIFY = "dehumidify"
    CONDENSATION = "condensation"


class LivingCardCode(StrEnum):
    """생활 카드 (D-033). 기준값은 config/living_v1.yaml 에만 있고 전부 가정값이다."""

    LAUNDRY_OK = "LAUNDRY_OK"  # 오늘은 널기 좋은 날
    LAUNDRY_HOLD = "LAUNDRY_HOLD"  # 비·눅눅함·미세먼지로 미루기
    NIGHT_SETPOINT = "NIGHT_SETPOINT"  # 밤새 식지 않음 + 냉방기 있음 → 설정온도·연속 운전
    NIGHT_TROPICAL = "NIGHT_TROPICAL"  # 밤새 식지 않음 (냉방기 없음·모름)
    NIGHT_VENT_LATER = "NIGHT_VENT_LATER"  # 몇 시쯤 바깥이 더 시원해짐
    DEHUMIDIFY = "DEHUMIDIFY"  # 환기로 습기를 뺄 수 없음
    DEHUMIDIFIER_NOT_AT_NIGHT = "DEHUMIDIFIER_NOT_AT_NIGHT"  # 여름밤에는 제습기 대신 에어컨 제습
    CONDENSATION_VENT = "CONDENSATION_VENT"  # 겨울 결로 위험 → 짧은 환기
