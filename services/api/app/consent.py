"""개인정보 수집·이용 동의 문서 (D-060). 내용은 `config/consent_v1.yaml` 에만 둔다."""

from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field


class ConsentItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1)
    note: str | None = None


class LocationUse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: str = Field(min_length=1)
    stored: bool
    legal_review: Literal["pending", "done"]


class ConsentDocument(BaseModel):
    """동의를 받을 때 알려야 하는 네 가지(목적, 항목, 보유 기간, 거부 권리)와 버전."""

    model_config = ConfigDict(extra="forbid")

    version: str = Field(min_length=1, max_length=32)
    status: Literal["draft", "final"]
    purposes: list[str] = Field(min_length=1)
    required_items: list[ConsentItem] = Field(min_length=1)
    optional_items: list[ConsentItem] = []
    not_collected: list[str] = []
    location_use: LocationUse | None = None
    retention: str = Field(min_length=1)
    refusal: str = Field(min_length=1)
    controller: str | None = None  # 정해지지 않았으면 None. 화면은 '확정 필요'로 보인다
    privacy_officer: str | None = None


def load_consent_document(path: Path) -> ConsentDocument:
    return ConsentDocument.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
