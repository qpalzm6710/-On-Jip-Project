"""Demo-only router. main.py mounts it only when APP_MODE=demo. WP4 implements."""

from fastapi import APIRouter

from app.domain.api import DemoScenarioList, DemoScenarioSelect, ErrorResponse

router = APIRouter(prefix="/api/v1/demo", tags=["demo"])


@router.get(
    "/scenarios", response_model=DemoScenarioList, responses={401: {"model": ErrorResponse}}
)
def list_scenarios():
    raise NotImplementedError


@router.put("/scenario", response_model=DemoScenarioList, responses={401: {"model": ErrorResponse}})
def select_scenario(body: DemoScenarioSelect):
    """Sets households.demo_scenario (+ demo_scenario_set_at) for the session household."""
    raise NotImplementedError
