"""Application wiring, lifecycle, error contract and secret-safe logging."""

import logging
import re
import traceback
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from urllib.parse import quote, quote_plus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.engine import make_url
from starlette.exceptions import HTTPException

from app import indoor_estimate
from app.benefits import load_benefits_config
from app.consent import load_consent_document
from app.db.recorder import DatabaseCallRecorder
from app.db.session import create_database
from app.domain.enums import Mode
from app.domain.regions import RegionRegistry
from app.indoor_model import IndoorModel
from app.living import load_living_config
from app.notify import load_notify_config, send_webpush
from app.outfit import load_outfit_config
from app.participation import LoginLimiter
from app.providers.ggclimate import GgClimateRegionProvider, NullRegionProvider
from app.report import load_report_config
from app.routers import (
    access,
    accounts,
    actions,
    admin,
    feedback,
    guide,
    history,
    home,
    households,
    indoor,
    living_cards,
    participation,
    preferences,
    push,
    tariff,
)
from app.rules import engine as rule_engine
from app.settings import Settings, SettingsError, demo_clock, load_settings
from app.sunlight import load_building_index, load_sunlight_config

_SECRET_VALUES = set()
_QUERY_KEY = re.compile(r"(?i)(servicekey(?:=|%3d))([^&\s\"'<>]+)")


def redact(text):
    text = _QUERY_KEY.sub(r"\1[REDACTED]", str(text))
    for secret in sorted(_SECRET_VALUES, key=len, reverse=True):
        text = text.replace(secret, "[REDACTED]")
    return text


def redact_data(value):
    if isinstance(value, str):
        return redact(value)
    if isinstance(value, list):
        return [redact_data(item) for item in value]
    if isinstance(value, dict):
        return {key: redact_data(item) for key, item in value.items()}
    return value


def install_log_redaction(settings):
    for field in (
        settings.kma_service_key,
        settings.airkorea_service_key,
        settings.ggclimate_api_key,
        getattr(settings, "session_secret", None),
        getattr(settings, "admin_demo_password", None),
        getattr(settings, "live_access_password", None),
        getattr(settings, "vapid_private_key", None),
        getattr(settings, "tick_secret", None),
    ):
        if field and field.get_secret_value():
            value = field.get_secret_value()
            _SECRET_VALUES.update((value, quote(value, safe=""), quote_plus(value)))
    database_url = getattr(settings, "database_url", None)
    if database_url:
        _SECRET_VALUES.add(database_url)
        try:
            parsed = make_url(database_url)
            if parsed.get_backend_name() in {"postgres", "postgresql"}:
                for value in (parsed.username, parsed.password, parsed.host, parsed.database):
                    if value:
                        _SECRET_VALUES.update((value, quote(value, safe=""), quote_plus(value)))
        except Exception:
            pass  # Never log malformed connection information.
    previous = logging.getLogRecordFactory()
    if getattr(previous, "onjip_redaction", False):
        return

    def factory(*args, **kwargs):
        record = previous(*args, **kwargs)
        if record.name == "uvicorn.access" and isinstance(record.args, tuple):
            # uvicorn 접속 기록의 형식기는 인자 5개(주소·메서드·경로·버전·상태)를 꺼내 쓴다.
            # 인자를 비우면 요청마다 'Logging error' 가 나므로, 이 기록만 인자를 하나씩 가린다.
            record.args = tuple(redact(a) if isinstance(a, str) else a for a in record.args)
            return record
        record.msg = redact(record.getMessage())
        record.args = ()
        if record.exc_info:
            record.exc_text = redact("".join(traceback.format_exception(*record.exc_info)))
            record.exc_info = None
        if record.stack_info:
            record.stack_info = redact(record.stack_info)
        return record

    factory.onjip_redaction = True
    logging.setLogRecordFactory(factory)


def error_response(status_code, message):
    code = {
        401: "AUTH_REQUIRED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        409: "CONFLICT",
        422: "VALIDATION_ERROR",
        429: "RATE_LIMITED",
    }.get(status_code, "PROVIDER_UNAVAILABLE")
    return JSONResponse(
        status_code=status_code, content={"error": {"code": code, "message": redact(message)}}
    )


def _region_provider(settings, session_factory, recorder):
    """경기기후플랫폼 provider. 키가 없거나 꺼져 있으면 Null로 둔다 (D-025).

    live 전용이다. demo는 외부 키 없이 돌아야 하므로 지역 열환경도 붙이지 않는다.
    """
    if settings.app_mode is not Mode.LIVE:
        # demo 는 외부 키 없이 돌아야 하므로 합성 값을 준다 (D-027).
        from app.providers.fixtures import DemoRegionProvider

        return DemoRegionProvider()
    if (
        not settings.ggclimate_enabled
        or settings.ggclimate_api_key is None
        or not settings.ggclimate_api_key.get_secret_value().strip()
    ):
        return NullRegionProvider()
    return GgClimateRegionProvider(
        settings.ggclimate_api_key,
        mode=Mode.LIVE,
        grid=settings.ggclimate_sample_grid,
        delta_deg=settings.ggclimate_sample_delta_deg,
        timeout_s=settings.http_timeout_s,
        request_timeout_s=settings.provider_request_timeout_s,
        cache_ttl_s=settings.ggclimate_cache_ttl_s,
        daily_call_limit=settings.ggclimate_daily_call_limit,
        session_factory=session_factory,
        recorder=recorder,
    )


def create_app(settings: Settings | None = None, *, deps_overrides=None) -> FastAPI:
    settings = settings or load_settings()
    if settings.session_secret is None or not settings.session_secret.get_secret_value():
        raise SettingsError("SESSION_SECRET is required")
    install_log_redaction(settings)
    overrides = deps_overrides or {}
    engine, session_factory = create_database(
        settings.database_url, settings=settings, require_schema=True
    )
    rules = rule_engine.load_rules(settings.rules_path)
    report_config = load_report_config(settings.report_path)
    notify_config = load_notify_config(settings.notify_path)
    living_config = load_living_config(settings.living_path)
    outfit_config = load_outfit_config(settings.outfit_path)
    benefits_config = load_benefits_config(settings.benefits_path)
    sunlight_config = load_sunlight_config(settings.sunlight_path)
    building_index = (
        load_building_index(settings.buildings_path) if settings.buildings_path else None
    )

    @asynccontextmanager
    async def lifespan(app):
        try:
            yield
        finally:
            for provider in (
                app.state.weather_provider,
                app.state.air_provider,
                app.state.forecast_provider,
                app.state.region_provider,
                app.state.asos_provider,
            ):
                if provider is not None and hasattr(provider, "aclose"):
                    await provider.aclose()
            engine.dispose()

    app = FastAPI(title="On-Jip P0 internal API", version="0.1.0", lifespan=lifespan)
    access.install(app)
    state = app.state
    state.settings = settings
    state.engine = engine
    state.session_factory = session_factory
    pinned = demo_clock(settings)
    state.demo_now = pinned
    state.now = overrides.get(
        "clock", overrides.get("now", (lambda: pinned) if pinned else (lambda: datetime.now(UTC)))
    )
    state.rules = rules
    state.report_config = report_config
    state.notify_config = notify_config
    state.living_config = living_config
    state.outfit_config = outfit_config
    state.benefits_config = benefits_config
    state.consent_document = load_consent_document(settings.consent_path)
    state.sunlight_config = sunlight_config
    state.building_index = building_index
    # D-051: 실내온도 예측식. 파일이 없으면 추정 기능만 꺼지고 서버는 그대로 동작한다.
    model_dir = settings.indoor_model_path
    state.indoor_model = (
        IndoorModel(model_dir / "model.json", model_dir / "solar_table.json")
        if (model_dir / "model.json").is_file() and (model_dir / "solar_table.json").is_file()
        else None
    )
    demo_history = model_dir / "demo_history_2026.json"
    state.demo_history = (
        indoor_estimate.load_demo_history(demo_history)
        if settings.app_mode == Mode.DEMO and demo_history.is_file()
        else None
    )
    # 테스트는 push_sender 를 바꿔 끼워 외부 호출 없이 돈다.
    state.push_sender = overrides.get("push_sender") or (
        lambda subscription, payload: send_webpush(
            subscription, payload, settings=settings, config=notify_config
        )
    )
    state.login_limiter = LoginLimiter(settings)
    # D-059: 비밀번호 재설정 메일을 보내는 함수(to, subject, body).
    # 메일 서비스가 정해지기 전에는 없다.
    # 없으면 재설정 요청은 받되 메일을 보내지 않는다.
    state.mailer = overrides.get("mailer")
    state.registry = RegionRegistry.from_csv(settings.region_csv_path)
    state.weather_provider = overrides.get("weather_provider")
    state.air_provider = overrides.get("air_provider")
    state.forecast_provider = overrides.get("forecast_provider")
    # D-048: ASOS 일자료. 키가 없으면 None 이고 환기 시작 온도는 고정 기준이다.
    state.asos_provider = overrides.get("asos_provider")
    if state.asos_provider is None and settings.kma_apihub_key is not None:
        from app.providers.kma_asos import KmaAsosProvider

        state.asos_provider = KmaAsosProvider(
            settings.kma_apihub_key, timeout_s=settings.http_timeout_s
        )
    # 실황 provider 를 바꿔 끼운 쪽(테스트 등)은 외부 자료를 스스로 통제하겠다는 뜻이다.
    # 그때 예보만 실제 기상청으로 나가지 않도록, 예보도 함께 주입했을 때만 쓴다.
    forecast_follows_injection = (
        "weather_provider" in overrides and "forecast_provider" not in overrides
    )
    state.redact_data = redact_data
    recorder = DatabaseCallRecorder(session_factory, redact_data)
    state.region_provider = overrides.get("region_provider") or _region_provider(
        settings, session_factory, recorder
    )

    def live_providers():
        if state.weather_provider is None:
            from app.providers.kma import KmaWeatherProvider

            state.weather_provider = KmaWeatherProvider(
                settings.kma_service_key,
                mode=Mode.LIVE,
                available_after_min=settings.kma_ncst_available_after_min,
                timeout_s=settings.http_timeout_s,
                session_factory=session_factory,
                max_retries=settings.http_max_retries,
                request_timeout_s=settings.provider_request_timeout_s,
                daily_call_limit=settings.kma_daily_call_limit,
                recorder=recorder,
            )
        if state.air_provider is None:
            from app.providers.airkorea import AirKoreaProvider

            state.air_provider = AirKoreaProvider(
                settings.airkorea_service_key,
                session_factory=session_factory,
                mode=Mode.LIVE,
                timeout_s=settings.http_timeout_s,
                max_retries=settings.http_max_retries,
                request_timeout_s=settings.provider_request_timeout_s,
                daily_call_limit=settings.airkorea_daily_call_limit,
                recorder=recorder,
            )
        return state.weather_provider, state.air_provider

    def live_forecast():
        """초단기예보 provider (D-032). 꺼 두었으면 None 이고 예보 없이 동작한다."""
        if not settings.kma_forecast_enabled or forecast_follows_injection:
            return None
        if state.forecast_provider is None:
            from app.providers.kma_forecast import KmaForecastProvider

            state.forecast_provider = KmaForecastProvider(
                settings.kma_service_key,
                mode=Mode.LIVE,
                available_after_min=settings.kma_fcst_available_after_min,
                timeout_s=settings.http_timeout_s,
                session_factory=session_factory,
                max_retries=settings.http_max_retries,
                request_timeout_s=settings.provider_request_timeout_s,
                daily_call_limit=settings.kma_daily_call_limit,
                recorder=recorder,
            )
        return state.forecast_provider

    state.live_providers = live_providers
    state.live_forecast = live_forecast
    app.dependency_overrides.update({k: v for k, v in overrides.items() if callable(k)})

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc):
        response = error_response(exc.status_code, str(exc.detail))
        for name, value in (exc.headers or {}).items():
            response.headers.append(name, value)
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc):
        return error_response(422, "입력 형식을 확인해 주세요.")

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, exc):
        logging.getLogger("onjip").error("Request failed", exc_info=exc)
        response = error_response(500, "요청을 처리할 수 없습니다.")
        response.headers.update(access.SECURITY_HEADERS)
        return response

    for router in (
        participation,
        accounts,
        households,
        home,
        indoor,
        actions,
        feedback,
        history,
        admin,
        push,
        preferences,
        tariff,
        living_cards,
        guide,
    ):
        app.include_router(router.router)
    if settings.app_mode == Mode.DEMO:
        from app.routers import demo

        app.include_router(demo.router)

    @app.api_route(
        "/{path:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
        include_in_schema=False,
    )
    async def spa(path: str, request: Request):
        if not settings.serve_static:
            return error_response(404, "경로를 찾을 수 없습니다.")
        if path == "api" or path.startswith("api/"):
            return error_response(404, "경로를 찾을 수 없습니다.")
        if request.method not in {"GET", "HEAD"}:
            return error_response(405, "허용되지 않은 요청 방식입니다.")
        root = settings.web_dist_path.resolve()
        candidate = (root / path).resolve()
        if candidate.is_relative_to(root) and candidate.is_file():
            return FileResponse(candidate)
        if (root / "index.html").is_file():
            return FileResponse(root / "index.html")
        return error_response(404, "경로를 찾을 수 없습니다.")

    return app


def build_contract_app() -> FastAPI:
    """App with every route (incl. demo) for OpenAPI export only."""
    from app.routers import demo

    app = FastAPI(title="On-Jip P0 internal API", version="0.1.0")
    for router in (
        participation,
        accounts,
        households,
        home,
        indoor,
        actions,
        feedback,
        history,
        admin,
        push,
        preferences,
        tariff,
        living_cards,
        guide,
        demo,
    ):
        app.include_router(router.router)
    return app
