"""요금 계산 기준과 목표 금액 환산 (D-053)."""

from datetime import timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.db.models import Household
from app.domain.api import ErrorResponse, TariffPlanOut
from app.kepco import billing_period, month_parts
from app.routers.deps import current_household, get_db

KST = ZoneInfo("Asia/Seoul")
DB_DEP = Depends(get_db)
HOUSEHOLD_DEP = Depends(current_household)

router = APIRouter(prefix="/api/v1", tags=["tariff"])


def build_plan(household, config, now) -> TariffPlanOut:
    tariff = config.kepco
    today = now.astimezone(KST).date()
    start, end = billing_period(household.meter_reading_day, today)
    parts = month_parts(start, end)
    contract = household.contract_type or config.contract_type
    discount = household.bill_discount_won or 0
    summer_days = sum(days for month, days in parts if month in tariff.summer_months)
    total_days = (end - start).days + 1
    plan = TariffPlanOut(
        tariff_source=tariff.source,
        tariff_effective_from=tariff.effective_from,
        period_start=start,
        period_end=end,
        period_basis="meter_day" if household.meter_reading_day else "calendar_month",
        prorated=0 < summer_days < total_days,
        contract_type=contract,
        contract_basis="household" if household.contract_type else "assumed",
        discount_won=discount,
        budget_won=household.monthly_budget_won,
    )
    # 지난달 사용량: 직접 입력한 값이 먼저다.
    # 없으면 지난달 요금을 지난 사용 기간의 요금표로 거꾸로 푼다.
    if household.monthly_usage_kwh is not None:
        plan.last_usage_kwh = household.monthly_usage_kwh
        plan.last_usage_basis = "entered_kwh"
    elif household.last_bill_won is not None:
        previous = billing_period(household.meter_reading_day, start - timedelta(days=1))
        usage = tariff.kwh_for_bill(
            household.last_bill_won,
            month_parts(*previous),
            contract=contract,
            discount_won=discount,
        )
        if usage is not None:
            plan.last_usage_kwh = usage
            plan.last_usage_basis = "from_bill"
    if household.monthly_budget_won is not None:
        budget_kwh = tariff.kwh_for_bill(
            household.monthly_budget_won, parts, contract=contract, discount_won=discount
        )
        plan.budget_kwh = budget_kwh
        plan.budget_too_low = budget_kwh is None
        if budget_kwh is not None and plan.last_usage_kwh is not None:
            plan.delta_kwh = round(budget_kwh - plan.last_usage_kwh, 1)
            if household.cooling_power_w:
                hours = plan.delta_kwh * 1000 / household.cooling_power_w
                plan.delta_cooling_hours = round(hours, 1)
                plan.delta_cooling_hours_per_day = round(hours / total_days, 1)
    return plan


@router.get("/tariff/plan", response_model=TariffPlanOut, responses={401: {"model": ErrorResponse}})
def get_tariff_plan(request: Request, household: Household = HOUSEHOLD_DEP, db: Session = DB_DEP):
    state = request.app.state
    return build_plan(db.get(Household, household.id), state.report_config, state.now())
