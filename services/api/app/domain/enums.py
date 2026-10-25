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

    VENTILATE = "VENTILATE"
    CLOSE_WINDOW = "CLOSE_WINDOW"
    USE_COOLING = "USE_COOLING"
    USE_HEATING = "USE_HEATING"
    CHECK_COMFORT = "CHECK_COMFORT"
    KEEP_SETTING = "KEEP_SETTING"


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

    NO_DEVICE = "no_device"
    COST_CONCERN = "cost_concern"
    WINDOW_HARD = "window_hard"


class ComfortFeeling(StrEnum):
    HOT = "hot"  # 더워요
    OK = "ok"  # 딱 좋아요
    COLD = "cold"  # 추워요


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
    UPSTREAM_UNAVAILABLE = "upstream_unavailable"  # timeouts, 5xx, DB/HTTP errors upstream
    PARSE_ERROR = "parse_error"  # unexpected body -> code bug, not 외부 대기
    UNKNOWN = "unknown"


class DemoScenario(StrEnum):
    """Design 19.3 demo scenarios."""

    VENTILATE_OK = "ventilate_ok"
    RAIN_BLOCK = "rain_block"  # 강수 단독
    DUST_BLOCK = "dust_block"  # 미세먼지 단독
    HEAT_ALERT = "heat_alert"
    COLD_ALERT = "cold_alert"
    NO_INDOOR = "no_indoor"
