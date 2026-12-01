"""Rule engine input/output contract. Master-owned contract."""

from pydantic import BaseModel, Field

from .enums import (
    ActionCode,
    ComfortFeeling,
    DataStatus,
    HeatingType,
    Mode,
    Outcome,
    ReasonCode,
    YesNoUnknown,
)
from .env import UtcDatetime


class DemoFlags(BaseModel):
    """Demo-only alert flags. Must never be constructed from a live request path."""

    heat_alert: bool = False
    cold_alert: bool = False


class ComfortContext(BaseModel):
    """Latest resident comfort answer (within rules.comfort_recent_min) plus household devices."""

    feeling: ComfortFeeling | None = None
    has_cooling: YesNoUnknown = YesNoUnknown.UNKNOWN
    heating_type: HeatingType = HeatingType.UNKNOWN
    # D-065: 오늘 '끈적해요'를 남겼는가. 집 안 습도를 모른 채 환기를 볼 때 더 엄격한 기준을 쓴다.
    sticky_today: bool = False


class RecommendationDraft(BaseModel):
    """Output of rules.engine.evaluate(). Persisted by the home router."""

    mode: Mode
    action_code: ActionCode
    outcome: Outcome
    secondary_action: ActionCode | None = None  # e.g. USE_COOLING shown with CLOSE_WINDOW
    reason_codes: list[ReasonCode]
    title: str  # short resident-facing sentence (Korean)
    message: str  # reason text (Korean)
    alternatives: list[str] = Field(default_factory=list)  # 확인 가능한 대체 행동
    withheld: list[ActionCode] = Field(default_factory=list)  # actions held back due to data
    data_status: DataStatus
    rule_version: str
    model_version: None = None  # no model in P0
    created_at: UtcDatetime
    valid_until: UtcDatetime
