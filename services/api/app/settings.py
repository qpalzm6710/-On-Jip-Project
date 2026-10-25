"""Server settings from environment variables only.

APP_MODE must be "demo" or "live"; a missing or invalid value aborts startup.
Secrets are SecretStr so they never appear in repr/logs.
"""

import os
from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.domain.enums import Mode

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

    kma_service_key: SecretStr | None = Field(default=None, validation_alias="KMA_SERVICE_KEY")
    airkorea_service_key: SecretStr | None = Field(
        default=None, validation_alias="AIRKOREA_SERVICE_KEY"
    )
    ggclimate_api_key: SecretStr | None = Field(default=None, validation_alias="GGCLIMATE_API_KEY")

    database_url: str = Field(
        default=f"sqlite:///{(REPO_ROOT / 'onjip.db').as_posix()}", validation_alias="DATABASE_URL"
    )
    session_secret: SecretStr | None = Field(default=None, validation_alias="SESSION_SECRET")
    admin_demo_password: SecretStr | None = Field(
        default=None, validation_alias="ADMIN_DEMO_PASSWORD"
    )
    cookie_secure: bool = Field(default=False, validation_alias="COOKIE_SECURE")

    rules_path: Path = Field(
        default=REPO_ROOT / "config" / "rules_v0.yaml", validation_alias="RULES_PATH"
    )
    region_csv_path: Path = Field(
        default=REPO_ROOT / "data" / "reference" / "gyeonggi_dong_grid.csv",
        validation_alias="REGION_CSV_PATH",
    )
    web_dist_path: Path = Field(
        default=REPO_ROOT / "apps" / "web" / "dist", validation_alias="WEB_DIST_PATH"
    )

    # KMA: minutes after the hour before that hour's 초단기실황 is served (see DECISIONS.md).
    kma_ncst_available_after_min: int = Field(
        default=10, validation_alias="KMA_NCST_AVAILABLE_AFTER_MIN"
    )
    http_timeout_s: float = Field(default=10.0, validation_alias="HTTP_TIMEOUT_S")
    session_ttl_s: int = Field(default=2592000, validation_alias="SESSION_TTL_S", gt=0)
    admin_session_ttl_s: int = Field(default=1800, validation_alias="ADMIN_SESSION_TTL_S", gt=0)


class SettingsError(RuntimeError):
    pass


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
