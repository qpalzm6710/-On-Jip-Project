"""경기도민이 이미 받을 수 있는 제도 안내 (DECISIONS D-037).

시온은 포인트·쿠폰을 주지 않는다(D-035). 있는 제도로 연결만 한다. 대상 여부를 판정하지
않으며, 소득·수급 여부를 묻지 않는다. 내용은 `config/benefits_v1.yaml` 에만 둔다.
"""

from datetime import date, datetime
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

import yaml
from pydantic import BaseModel, ConfigDict, Field, HttpUrl

KST = ZoneInfo("Asia/Seoul")


class BenefitLinkConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str = Field(min_length=1)
    url: HttpUrl


class BenefitItemConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(pattern=r"^[A-Z0-9_]+$")
    title: str = Field(min_length=1)
    summary: str = Field(min_length=1)
    details: list[str] = []
    contact: str = Field(min_length=1)
    links: list[BenefitLinkConfig] = []
    # always: 모두에게 / pays_electricity_separately: 전기요금을 따로 낸다고 답한 가구에만
    show_when: Literal["always", "pays_electricity_separately"]
    show_until: date  # 이날이 지나면 내린다(다시 확인해야 하는 정보)
    safety_notice: str | None = None  # 4단계 안전 안내 중 홈에 붙는 한 줄
    sources: list[HttpUrl] = Field(min_length=1)


class BenefitsConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    benefits_version: str = Field(min_length=1)
    checked_at: date
    lead: str = Field(min_length=1)
    items: list[BenefitItemConfig] = Field(min_length=1)

    def model_post_init(self, _context: object) -> None:
        codes = [item.code for item in self.items]
        if len(codes) != len(set(codes)):
            raise ValueError("제도 안내 code 가 겹친다")


def load_benefits_config(path: Path) -> BenefitsConfig:
    return BenefitsConfig.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


def visible_items(config: BenefitsConfig, pays_separately: str | None, now: datetime):
    """이 가구에 보여 줄 항목. 기한이 지난 항목과 조건이 맞지 않는 항목은 뺀다."""
    today = now.astimezone(KST).date()
    out = []
    for item in config.items:
        if item.show_until < today:
            continue
        if item.show_when == "pays_electricity_separately" and pays_separately != "yes":
            continue
        out.append(item)
    return out


def safety_item(config: BenefitsConfig, now: datetime):
    """안전 안내 중 홈에 붙일 항목 (첫 번째로 safety_notice 를 가진, 기한 안의 항목)."""
    today = now.astimezone(KST).date()
    for item in config.items:
        if item.safety_notice and item.show_until >= today:
            return item
    return None
