from fastapi import APIRouter

from app.domain.api import ErrorResponse, HomeResponse, MetaOut

router = APIRouter(prefix="/api/v1", tags=["home"])


@router.get("/meta", response_model=MetaOut)
def get_meta():
    """Public: server mode, rule version. Mode is read-only here."""
    raise NotImplementedError


@router.get("/home", response_model=HomeResponse, responses={401: {"model": ErrorResponse}})
async def get_home():
    """providers -> snapshot persisted -> rules.evaluate -> recommendation persisted -> response.

    Reuses the latest recommendation while it is unexpired and its inputs (snapshot source
    observations, effective indoor reading, demo scenario) are unchanged.
    """
    raise NotImplementedError
