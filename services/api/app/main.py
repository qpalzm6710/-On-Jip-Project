"""FastAPI app factory. WP1 implements wiring; demo router mounting rule is contract."""

from fastapi import FastAPI

from app.domain.enums import Mode
from app.routers import actions, admin, feedback, history, home, households, indoor
from app.settings import Settings, get_settings


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()  # raises SettingsError -> server does not start
    app = FastAPI(title="On-Jip P0 internal API", version="0.1.0")
    app.state.settings = settings
    for r in (households, home, indoor, actions, feedback, history, admin):
        app.include_router(r.router)
    if settings.app_mode == Mode.DEMO:
        from app.routers import demo

        app.include_router(demo.router)
    return app


def build_contract_app() -> FastAPI:
    """App with every route (incl. demo) for OpenAPI export only."""
    from app.routers import demo

    app = FastAPI(title="On-Jip P0 internal API", version="0.1.0")
    for r in (households, home, indoor, actions, feedback, history, admin, demo):
        app.include_router(r.router)
    return app
