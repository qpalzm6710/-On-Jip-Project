"""뽀송 캐시: 행동 기준 적립 (DECISIONS D-034).

원칙:
  - 절감액이 아니라 행동에 붙는다. 금액으로 환산하지 않는다(단위 P).
  - 냉방을 켜거나 끈 일에는 적립하지 않는다. 위험 구간에서는 적립도 표시도 하지 않는다.
  - 기준값은 `config/points_v1.yaml` 에만 둔다. 설계값이며 재원·교환은 정해지지 않았다.
  - 원장(point_ledger)은 덧붙이기만 한다. 같은 일로 두 번 적립하지 않는다(source_key 유일).
"""

from datetime import datetime
from pathlib import Path
from uuid import uuid4
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.db.models import PointLedger
from app.domain.enums import ActionCode, LivingCardCode, Mode, Outcome

KST = ZoneInfo("Asia/Seoul")
Points = Field(gt=0)


class PointsConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    points_version: str = Field(min_length=1)
    enabled_modes: list[Mode]
    daily_cap: int = Field(gt=0)
    action_points: dict[ActionCode, int]
    living_points: dict[LivingCardCode, int]
    hidden_reason_codes: list[str]

    def model_post_init(self, _context: object) -> None:
        if any(v <= 0 for v in (*self.action_points.values(), *self.living_points.values())):
            raise ValueError("적립 포인트는 0보다 커야 한다")
        # 냉방·쉼터·난방에 포인트가 걸리지 않게 설정 단계에서 막는다 (D-034).
        blocked = {ActionCode.USE_COOLING, ActionCode.GO_SHELTER, ActionCode.USE_HEATING}
        if blocked & set(self.action_points):
            raise ValueError("냉방·쉼터·난방 행동에는 적립할 수 없다")

    def enabled(self, mode) -> bool:
        return mode in self.enabled_modes

    def hidden(self, recommendation) -> bool:
        """위험 안내 중인가. 그때는 적립하지 않고 포인트를 보여 주지 않는다."""
        return bool(set(self.hidden_reason_codes) & set(recommendation.reason_codes))

    def for_action(self, recommendation) -> int:
        """이 권고에 '했어요'를 누르면 받을 포인트. 대상이 아니면 0."""
        if recommendation.outcome != Outcome.ADVICE or self.hidden(recommendation):
            return 0
        return self.action_points.get(recommendation.action_code, 0)


def load_points_config(path: Path) -> PointsConfig:
    return PointsConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


def kst_date(now: datetime) -> str:
    return now.astimezone(KST).strftime("%Y-%m-%d")


def _day_start(now: datetime) -> datetime:
    return now.astimezone(KST).replace(hour=0, minute=0, second=0, microsecond=0)


def _sum(db, household, *conditions) -> int:
    return db.scalar(
        select(func.coalesce(func.sum(PointLedger.points), 0)).where(
            PointLedger.household_id == household.id,
            PointLedger.mode == household.mode,
            *conditions,
        )
    )


def balance(db, household) -> int:
    return _sum(db, household)


def today_earned(db, household, now: datetime) -> int:
    return _sum(db, household, PointLedger.created_at >= _day_start(now))


def existing(db, household, source_key: str):
    return db.scalar(
        select(PointLedger).where(
            PointLedger.household_id == household.id,
            PointLedger.mode == household.mode,
            PointLedger.source_key == source_key,
        )
    )


def award(
    db,
    household,
    *,
    source_key: str,
    kind: str,
    code: str,
    points: int,
    recommendation_id: str | None,
    now: datetime,
    config: PointsConfig,
) -> tuple[int, bool]:
    """적립하고 (적립된 포인트, 이미 적립돼 있었는가)를 돌려준다.

    하루 상한에 걸리면 남은 만큼만 준다. 남은 것이 없으면 0이며 원장에 쓰지 않는다.
    """
    row = existing(db, household, source_key)
    if row is not None:
        return row.points, True
    if not config.enabled(household.mode) or points <= 0:
        return 0, False
    granted = min(points, config.daily_cap - today_earned(db, household, now))
    if granted <= 0:
        return 0, False
    db.add(
        PointLedger(
            id=str(uuid4()),
            household_id=household.id,
            mode=household.mode,
            source_key=source_key,
            kind=kind,
            code=code,
            points=granted,
            recommendation_id=recommendation_id,
            points_version=config.points_version,
            created_at=now,
        )
    )
    try:
        db.commit()
    except IntegrityError:  # 같은 요청이 동시에 들어왔다
        db.rollback()
        row = existing(db, household, source_key)
        if row is None:
            raise
        return row.points, True
    return granted, False
