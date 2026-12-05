"""Demo-only router. main.py mounts it only when APP_MODE=demo."""

from collections.abc import AsyncIterator
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.db.models import Household
from app.domain.api import DemoScenarioInfo, DemoScenarioList, DemoScenarioSelect, ErrorResponse
from app.domain.enums import Mode
from app.providers.fixtures import list_scenarios as scenario_definitions
from app.providers.fixtures import stored_scenario
from app.routers.deps import current_household, get_db, get_settings_dep
from app.settings import Settings

# Preserve the fixed public handler signatures. An async yield dependency scopes this
# context to one request; sync handlers inherit that context in FastAPI's worker thread.
_context: ContextVar[tuple[Household, Session]] = ContextVar("demo_request_context")


def _require_demo(settings: Annotated[Settings, Depends(get_settings_dep)]) -> None:
    if settings.app_mode != Mode.DEMO:
        raise HTTPException(status_code=404, detail="Not Found")


async def _request_context(
    household: Annotated[Household, Depends(current_household)],
    db: Annotated[Session, Depends(get_db)],
) -> AsyncIterator[None]:
    if household.mode != Mode.DEMO:
        raise HTTPException(status_code=404, detail="Not Found")
    token = _context.set((household, db))
    try:
        yield
    finally:
        _context.reset(token)


router = APIRouter(
    prefix="/api/v1/demo",
    tags=["demo"],
    dependencies=[Depends(_require_demo), Depends(_request_context)],
)


@router.get(
    "/scenarios", response_model=DemoScenarioList, responses={401: {"model": ErrorResponse}}
)
def list_scenarios():
    household, _ = _context.get()
    return DemoScenarioList(
        # QA X5: the home default (환기 가능) is the current scenario until one is chosen.
        current=stored_scenario(household.demo_scenario),
        items=[
            DemoScenarioInfo(id=s.id, label=s.label, description=s.description)
            for s in scenario_definitions()
        ],
    )


@router.put("/scenario", response_model=DemoScenarioList, responses={401: {"model": ErrorResponse}})
def select_scenario(body: DemoScenarioSelect, request: Request):
    """Sets households.demo_scenario (+ demo_scenario_set_at) for the session household."""
    household, db = _context.get()
    household.demo_scenario = body.scenario.value
    clock = getattr(request.app.state, "now", None)
    household.demo_scenario_set_at = clock() if clock else datetime.now(UTC)
    household.updated_at = household.demo_scenario_set_at
    db.add(household)
    db.commit()
    return list_scenarios()
