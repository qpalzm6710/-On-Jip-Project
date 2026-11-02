"""체감형 '안심·절약 기록' 리포트 집계 (D-026).

확정본 0.7절의 세 가지 체감 지표를 가구의 응답 기록에서 계산한다. 새 테이블은 쓰지 않는다
(recommendations / action_events / comfort_feedback 만으로 계산한다).

모든 수치는 거주자의 자기보고('했어요')에 기반한 **추정**이다. 실제 냉방 가동 여부나 실내
온도 변화를 측정하지 않는다. 요금 환산은 근거가 확정되기 전까지 계산하지 않는다
(`tariff_confirmed: false` → `saved_won`은 None, 화면은 '요금 환산 기준 확인 중').
"""

from datetime import datetime, timedelta
from pathlib import Path

import yaml
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import ActionEvent, ComfortFeedback, Household, RecommendationRow
from app.domain.api import ReportOut
from app.domain.enums import ActionCode, ActionResponse, ComfortFeeling

# [1] 비용 체감: 자연 환기로 냉방을 아낀 것으로 보는 권고
SAVING_ACTIONS = (ActionCode.VENTILATE,)
# [2] 건강 체감: 위험 온도를 피한 것으로 보는 권고 ([3·4단계])
PROTECTING_ACTIONS = (ActionCode.USE_COOLING, ActionCode.GO_SHELTER)


class ReportConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    report_version: str = Field(min_length=1)
    period_days: int = Field(gt=0, le=365)
    saved_minutes_per_ventilation: int = Field(gt=0)
    protected_minutes_per_action: int = Field(gt=0)
    tariff_confirmed: bool = False
    cooling_power_kw: float | None = Field(default=None, gt=0)
    tariff_won_per_kwh: float | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def _tariff_needs_both(self):
        if self.tariff_confirmed and (
            self.cooling_power_kw is None or self.tariff_won_per_kwh is None
        ):
            raise ValueError(
                "tariff_confirmed: true 이면 cooling_power_kw 와 "
                "tariff_won_per_kwh 가 모두 있어야 한다"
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
    saved_won = None
    if config.tariff_confirmed:
        kwh = (saved_minutes / 60) * config.cooling_power_kw
        saved_won = int(round(kwh * config.tariff_won_per_kwh))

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
        saved_won=saved_won,
        tariff_confirmed=config.tariff_confirmed,
        protected_minutes=protective * config.protected_minutes_per_action,
        protective_done_count=protective,
        comfort_total=len(feelings),
        comfort_ok_count=ok_count,
        comfort_ok_rate=(ok_count / len(feelings)) if feelings else None,
        hot_to_ok_count=hot_to_ok,
    )
