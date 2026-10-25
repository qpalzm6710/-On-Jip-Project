from fastapi import APIRouter, status

from app.domain.api import AdminLoginIn, AdminSummary, ErrorResponse

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])


@router.post(
    "/session", status_code=status.HTTP_204_NO_CONTENT, responses={401: {"model": ErrorResponse}}
)
def admin_login(body: AdminLoginIn):
    """Compare with ADMIN_DEMO_PASSWORD (constant-time); set signed `onjip_admin` cookie."""
    raise NotImplementedError


@router.get("/summary", response_model=AdminSummary, responses={401: {"model": ErrorResponse}})
def admin_summary():
    """Counts only rows whose mode == server mode."""
    raise NotImplementedError
