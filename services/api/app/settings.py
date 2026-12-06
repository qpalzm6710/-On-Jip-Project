"""Server settings from environment variables only.

APP_MODE must be "demo" or "live"; a missing or invalid value aborts startup.
Secrets are SecretStr so they never appear in repr/logs.
"""

import os
from datetime import UTC, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.domain.enums import Mode

KST = timezone(timedelta(hours=9))
REPO_ROOT = Path(__file__).resolve().parents[3]
# ONJIP_ENV_FILE="" disables .env loading (tests must never read real keys).
_ENV_FILE = os.environ.get("ONJIP_ENV_FILE", str(REPO_ROOT / ".env")) or None


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        env_ignore_empty=True,  # blank lines in .env (e.g. DATABASE_URL=) keep defaults
    )

    app_mode: Mode = Field(validation_alias="APP_MODE")  # required, no default
    app_env: Literal["development", "production"] = Field(
        default="development", validation_alias="APP_ENV"
    )
    serve_static: bool = Field(default=True, validation_alias="SERVE_STATIC")
    live_access_password: SecretStr | None = Field(
        default=None, validation_alias="LIVE_ACCESS_PASSWORD"
    )
    access_session_ttl_s: int = Field(default=28800, validation_alias="ACCESS_SESSION_TTL_S", gt=0)

    kma_service_key: SecretStr | None = Field(default=None, validation_alias="KMA_SERVICE_KEY")
    # D-048: 기상청 API허브 인증키(ASOS 일자료). 공공데이터포털 키(KMA_SERVICE_KEY)와 다르다.
    kma_apihub_key: SecretStr | None = Field(default=None, validation_alias="KMA_APIHUB_KEY")
    airkorea_service_key: SecretStr | None = Field(
        default=None, validation_alias="AIRKOREA_SERVICE_KEY"
    )
    ggclimate_api_key: SecretStr | None = Field(default=None, validation_alias="GGCLIMATE_API_KEY")

    database_url: str = Field(
        default=f"sqlite:///{(REPO_ROOT / 'onjip.db').as_posix()}",
        validation_alias="DATABASE_URL",
        repr=False,
    )
    db_pool_size: int = Field(default=1, validation_alias="DB_POOL_SIZE", ge=1)
    db_max_overflow: int = Field(default=1, validation_alias="DB_MAX_OVERFLOW", ge=0)
    db_pool_timeout_s: int = Field(default=5, validation_alias="DB_POOL_TIMEOUT_S", gt=0)
    db_connect_timeout_s: int = Field(default=5, validation_alias="DB_CONNECT_TIMEOUT_S", gt=0)
    session_secret: SecretStr | None = Field(default=None, validation_alias="SESSION_SECRET")
    admin_demo_password: SecretStr | None = Field(
        default=None, validation_alias="ADMIN_DEMO_PASSWORD"
    )
    cookie_secure: bool = Field(
        default_factory=lambda data: data.get("app_env") == "production",
        validation_alias="COOKIE_SECURE",
    )

    # D-051: 실내온도 예측식의 계수와 맑은 날 일사 표가 있는 폴더.
    indoor_model_path: Path = Field(
        default=REPO_ROOT / "data" / "reference" / "indoor_model",
        validation_alias="INDOOR_MODEL_PATH",
    )
    rules_path: Path = Field(
        default=REPO_ROOT / "config" / "rules_v0.yaml", validation_alias="RULES_PATH"
    )
    report_path: Path = Field(
        default=REPO_ROOT / "config" / "report_v1.yaml", validation_alias="REPORT_PATH"
    )
    notify_path: Path = Field(
        default=REPO_ROOT / "config" / "notify_v1.yaml", validation_alias="NOTIFY_PATH"
    )
    living_path: Path = Field(
        default=REPO_ROOT / "config" / "living_v1.yaml", validation_alias="LIVING_PATH"
    )
    # F-013 오늘 옷차림 기준
    outfit_path: Path = Field(
        default=REPO_ROOT / "config" / "outfit_v1.yaml", validation_alias="OUTFIT_PATH"
    )
    # D-037 제도 안내, D-038 우리 집 창 일조
    consent_path: Path = Field(
        default=REPO_ROOT / "config" / "consent_v1.yaml", validation_alias="CONSENT_PATH"
    )
    benefits_path: Path = Field(
        default=REPO_ROOT / "config" / "benefits_v1.yaml", validation_alias="BENEFITS_PATH"
    )
    sunlight_path: Path = Field(
        default=REPO_ROOT / "config" / "sunlight_v1.yaml", validation_alias="SUNLIGHT_PATH"
    )
    # 시범 건물 자료. 빈 값이면 일조 기능이 꺼진다(건물 선택·일조 화면이 '자료 없음'이 된다).
    buildings_path: Path | None = Field(
        default=REPO_ROOT / "data" / "reference" / "suwon_jangan_buildings.json.gz",
        validation_alias="BUILDINGS_PATH",
    )
    region_csv_path: Path = Field(
        default=REPO_ROOT / "data" / "reference" / "gyeonggi_dong_grid.csv",
        validation_alias="REGION_CSV_PATH",
    )
    # 현장 시연용 시계 고정. APP_MODE=demo 에서만 허용한다(live 에서 설정하면 시작 실패).
    # 예: 2026-08-14T15:00 (시간대를 안 쓰면 한국 시간). 판단 로직이 보는 now() 한 곳만 바뀐다.
    demo_now: str | None = Field(default=None, validation_alias="DEMO_NOW")
    web_dist_path: Path = Field(
        default=REPO_ROOT / "apps" / "web" / "dist", validation_alias="WEB_DIST_PATH"
    )

    # KMA: minutes after the hour before that hour's 초단기실황 is served (see DECISIONS.md).
    kma_ncst_available_after_min: int = Field(
        default=10, validation_alias="KMA_NCST_AVAILABLE_AFTER_MIN"
    )
    # KMA 초단기예보 (D-032). 명세: HH30 발표분은 HH45부터 받을 수 있다 → 발표 후 15분.
    kma_forecast_enabled: bool = Field(default=True, validation_alias="KMA_FORECAST_ENABLED")
    kma_fcst_available_after_min: int = Field(
        default=15, validation_alias="KMA_FCST_AVAILABLE_AFTER_MIN", ge=0, lt=60
    )
    http_timeout_s: float = Field(default=5.0, validation_alias="HTTP_TIMEOUT_S", gt=0, le=5)
    http_max_retries: int = Field(default=1, validation_alias="HTTP_MAX_RETRIES", ge=0, le=1)
    provider_request_timeout_s: float = Field(
        default=20.0, validation_alias="PROVIDER_REQUEST_TIMEOUT_S", gt=0, le=25
    )
    airkorea_daily_call_limit: int = Field(
        default=400, validation_alias="AIRKOREA_DAILY_CALL_LIMIT", ge=0
    )
    # Zero disables the optional KMA cap; AirKorea zero stops all new calls.
    kma_daily_call_limit: int = Field(default=0, validation_alias="KMA_DAILY_CALL_LIMIT", ge=0)
    # 경기기후플랫폼 (D-025). 더위 등급 래스터는 건물 단위 해상도라 한 점이 행정동을 대표하지
    # 못한다. 대표점 주변 grid x grid 격자를 샘플링해 중앙값으로 요약한다.
    # 래스터는 LiDAR 분석 산출물이라 시간에 따라 변하지 않으므로 캐시를 길게 둔다.
    # 호출 한도는 [미확인]이다. 0은 상한 없음이며 시범 동 운영 중 상한이 필요하면 올려 잡는다.
    ggclimate_enabled: bool = Field(default=True, validation_alias="GGCLIMATE_ENABLED")
    ggclimate_sample_grid: int = Field(
        default=5, validation_alias="GGCLIMATE_SAMPLE_GRID", ge=1, le=9
    )
    ggclimate_sample_delta_deg: float = Field(
        default=0.006, validation_alias="GGCLIMATE_SAMPLE_DELTA_DEG", gt=0, le=0.05
    )
    ggclimate_cache_ttl_s: int = Field(
        default=86400, validation_alias="GGCLIMATE_CACHE_TTL_S", gt=0
    )
    ggclimate_daily_call_limit: int = Field(
        default=0, validation_alias="GGCLIMATE_DAILY_CALL_LIMIT", ge=0
    )
    # Web Push (D-031). 세 값이 모두 있어야 알림이 켜진다. 하나라도 없으면 알림 기능은 꺼진 채로
    # 서버가 정상 동작한다. 공개 키는 브라우저에 내려가는 값이고, 비밀 키는 서버에만 둔다.
    vapid_public_key: str | None = Field(default=None, validation_alias="VAPID_PUBLIC_KEY")
    vapid_private_key: SecretStr | None = Field(default=None, validation_alias="VAPID_PRIVATE_KEY")
    vapid_subject: str | None = Field(default=None, validation_alias="VAPID_SUBJECT")
    # 외부 스케줄러가 /api/v1/internal/tick 을 부를 때 보내는 비밀값. 없으면 tick은 닫혀 있다.
    tick_secret: SecretStr | None = Field(default=None, validation_alias="TICK_SECRET")
    session_ttl_s: int = Field(default=2592000, validation_alias="SESSION_TTL_S", gt=0)
    admin_session_ttl_s: int = Field(default=1800, validation_alias="ADMIN_SESSION_TTL_S", gt=0)
    # Participation codes: wrong tries per device before a lock, a looser cap per client IP
    # (many homes can share one IP, e.g. a building's Wi-Fi), lock length, and how long a
    # correct-but-unregistered code stays good while the 4 setup steps are filled in.
    login_max_failures: int = Field(default=5, validation_alias="LOGIN_MAX_FAILURES", gt=0)
    login_ip_max_failures: int = Field(default=30, validation_alias="LOGIN_IP_MAX_FAILURES", gt=0)
    login_lock_s: int = Field(default=300, validation_alias="LOGIN_LOCK_S", gt=0)
    code_pending_ttl_s: int = Field(default=3600, validation_alias="CODE_PENDING_TTL_S", gt=0)
    # D-077: 담당자용 익명 체감 집계에서 한 칸(주거유형×준공연대)을 보여 주는 최소 가구 수.
    # 이보다 적은 칸은 숫자를 숨긴다(가구 수가 적으면 집계여도 누구 응답인지 드러난다).
    insight_min_households: int = Field(
        default=5, validation_alias="INSIGHT_MIN_HOUSEHOLDS", ge=2
    )
    # Proxies in front of the app that append to X-Forwarded-For (0 = use the socket peer).
    # The client IP is the entry this many places from the right; set it to the real hop count,
    # otherwise a client can spoof the header to dodge the IP cap.
    forwarded_hops: int = Field(default=0, validation_alias="FORWARDED_HOPS", ge=0)


def push_enabled(settings) -> bool:
    """알림을 보낼 수 있는 설정인가 (VAPID 세 값이 모두 있어야 한다)."""
    return bool(
        settings.vapid_public_key
        and settings.vapid_subject
        and settings.vapid_private_key
        and settings.vapid_private_key.get_secret_value()
    )


class SettingsError(RuntimeError):
    pass


def demo_clock(settings) -> datetime | None:
    """DEMO_NOW 를 UTC 시각으로. 없으면 None. live 에서 쓰거나 형식이 틀리면 시작을 막는다."""
    raw = (settings.demo_now or "").strip()
    if not raw:
        return None
    if settings.app_mode != Mode.DEMO:
        raise SettingsError("DEMO_NOW is only allowed when APP_MODE=demo")
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        raise SettingsError("DEMO_NOW must be an ISO datetime such as 2026-08-14T15:00") from None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=KST)
    return parsed.astimezone(UTC)


def load_settings() -> Settings:
    try:
        s = Settings()  # type: ignore[call-arg]
    except ValidationError as e:
        fields = sorted({".".join(str(p) for p in err["loc"]) for err in e.errors()})
        # never echo input values (could contain secrets)
        raise SettingsError(f"invalid server configuration: {', '.join(fields)}") from None
    if s.session_secret is None:
        raise SettingsError("SESSION_SECRET is required")
    return s


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return load_settings()
