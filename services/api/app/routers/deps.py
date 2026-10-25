"""Shared FastAPI dependencies. WP1 implements; names/signatures are a master-owned contract.

Other routers (e.g. routers/demo.py owned by WP4) import these. Tests override them through
`app.dependency_overrides`.
"""

from collections.abc import Iterator

from fastapi import Request
from sqlalchemy.orm import Session

from app.db.models import Household
from app.settings import Settings


def get_settings_dep(request: Request) -> Settings:
    """Settings bound to the running app (request.app.state.settings)."""
    raise NotImplementedError


def get_db(request: Request) -> Iterator[Session]:
    """One SQLAlchemy session per request; commit is the handler's responsibility."""
    raise NotImplementedError


def current_household(request: Request) -> Household:
    """Resolve the household from the signed `onjip_session` cookie.

    Raises 401 AUTH_REQUIRED when missing/invalid/expired, or when the session/household mode
    differs from the server mode.
    """
    raise NotImplementedError


def require_admin(request: Request) -> None:
    """Validate the signed `onjip_admin` cookie; 401 otherwise."""
    raise NotImplementedError
