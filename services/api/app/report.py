"""체감형 '안심·절약 기록' 리포트 집계 (D-026).

확정본 0.7절의 세 가지 체감 지표를 가구의 응답 기록에서 계산한다. 새 테이블은 쓰지 않는다
(recommendations / action_events / comfort_feedback 만으로 계산한다).

모든 수치는 거주자의 자기보고('했어요')에 기반한 **추정**이다. 실제 냉방 가동 여부나 실내
온도 변화를 측정하지 않는다. 요금 환산은 근거가 확정되기 전까지 계산하지 않는다
(`tariff_confirmed: false` → `saved_won`은 None, 화면은 '요금 환산 기준 확인 중').

요금은 누진 구조라 한계비용으로 계산한다. 자세한 것은 `app.kepco` 와 D-028 을 본다.
"""

from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import ActionEvent, ComfortFeedback, Household, RecommendationRow
from app.domain.api import ReportOut
from app.domain.enums import ActionCode, ActionResponse, ComfortFeeling
from app.kepco import ContractType, KepcoTariff

KST = ZoneInfo("Asia/Seoul")

# [1] 비용 체감: 자연 환기로 냉방을 아낀 것으로 보는 권고
SAVING_ACTIONS = (ActionCode.VENTILATE,)
# [2] 건강 체감: 위험 온도를 피한 것으로 보는 권고 ([3·4단계])
PROTECTING_ACTIONS = (ActionCode.USE_COOLING, ActionCode.GO_SHELTER)  # GO_SHELTER: D-046 전 기록


class ReportConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    report_version: str = Field(min_length=1)
    period_days: int = Field(gt=0, le=365)
    saved_minutes_per_ventilation: int = Field(gt=0)
    protected_minutes_per_action: int = Field(gt=0)
    tariff_confirmed: bool = False
    contract_type: ContractType = "low_voltage"
    # 냉방기 가동 중 평균 소비전력(W). 명판의 '소비전력'이며 '냉방능력'이 아니다.
    cooling_power_w: float | None = Field(default=None, gt=0)
    # 냉방을 제외한 월 사용량(kWh). 누진 단계를 정한다.
    monthly_baseline_kwh: float | None = Field(default=None, ge=0)
    # D-089: '오늘 써도 되는 전기요금'을 이 단위(원)로 내림한다. 여유를 실제보다 크게 말하지 않는다.
    daily_allowance_round_won: int = Field(gt=0)
    kepco: KepcoTariff

    @model_validator(mode="after")
    def _tariff_needs_both(self):
        if self.tariff_confirmed and (
            self.cooling_power_w is None or self.monthly_baseline_kwh is None
        ):
            raise ValueError(
                "tariff_confirmed: true 이면 cooling_power_w 와 "
                "monthly_baseline_kwh 가 모두 있어야 한다"
            )
        return self


def load_report_config(path: Path) -> ReportConfig:
    return ReportConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


def _done_counts(db: Session, household: Household, since: datetime, actions) -> int:
    """기간 안에 해당 행동 코드 권고에 '했어요'로 답한 건수."""
    return (
        db.scalar(
            select(func.count())
            .select_from(ActionEvent)
            .join(RecommendationRow, RecommendationRow.id == ActionEvent.recommendation_id)
            .where(
                ActionEvent.household_id == household.id,
                ActionEvent.mode == household.mode,
                ActionEvent.response == ActionResponse.DONE,
                ActionEvent.created_at >= since,
                RecommendationRow.action_code.in_([a.value for a in actions]),
            )
        )
        or 0
    )


def build_report(
    db: Session, household: Household, config: ReportConfig, now: datetime
) -> ReportOut:
    since = now - timedelta(days=config.period_days)

    ventilation = _done_counts(db, household, since, SAVING_ACTIONS)
    protective = _done_counts(db, household, since, PROTECTING_ACTIONS)

    saved_minutes = ventilation * config.saved_minutes_per_ventilation
    # 가구가 입력한 값이 있으면 그 값을, 없으면 config의 가정값을 쓴다 (D-030).
    # 같은 2시간 냉방도 월 사용량과 기기에 따라 금액이 8배까지 벌어지므로, 전 가구에 같은
    # 상수를 쓰면 '가구별로 다른 척하는 단일 숫자'가 된다.
    power_w = household.cooling_power_w or config.cooling_power_w
    usage_kwh = (
        household.monthly_usage_kwh
        if household.monthly_usage_kwh is not None
        else config.monthly_baseline_kwh
    )
    contract = household.contract_type or config.contract_type
    known = sum(
        value is not None for value in (household.cooling_power_w, household.monthly_usage_kwh)
    )
    # 아낀 전력량: E = (P_avg x T) / 1000
    saved_kwh = (power_w or 0) * (saved_minutes / 60) / 1000
    saved_won = None
    tariff_basis = None
    if config.tariff_confirmed:
        # 누진 구조이므로 한계비용으로 계산한다. 기준 달은 집계 끝 시점의 한국 날짜 기준이다
        # (D-042: 요금표의 하계 구간은 한국 달력으로 정해진다).
        saved_won = config.kepco.marginal_cost(
            usage_kwh,
            saved_kwh,
            month=now.astimezone(KST).month,
            contract=contract,
        )
        tariff_basis = ("assumed", "partial", "household")[known]

    feelings = list(
        db.scalars(
            select(ComfortFeedback.feeling)
            .where(
                ComfortFeedback.household_id == household.id,
                ComfortFeedback.mode == household.mode,
                ComfortFeedback.created_at >= since,
            )
            .order_by(ComfortFeedback.created_at.asc(), ComfortFeedback.id.asc())
        )
    )
    ok_count = sum(1 for f in feelings if f == ComfortFeeling.OK)
    hot_to_ok = sum(
        1
        for prev, cur in zip(feelings, feelings[1:], strict=False)
        if prev == ComfortFeeling.HOT and cur == ComfortFeeling.OK
    )

    return ReportOut(
        report_version=config.report_version,
        period_days=config.period_days,
        ventilation_done_count=ventilation,
        saved_cooling_minutes=saved_minutes,
        saved_kwh=round(saved_kwh, 2) if config.tariff_confirmed else None,
        saved_won=saved_won,
        tariff_confirmed=config.tariff_confirmed,
        tariff_basis=tariff_basis,
        protected_minutes=protective * config.protected_minutes_per_action,
        protective_done_count=protective,
        comfort_total=len(feelings),
        comfort_ok_count=ok_count,
        comfort_ok_rate=(ok_count / len(feelings)) if feelings else None,
        hot_to_ok_count=hot_to_ok,
    )
