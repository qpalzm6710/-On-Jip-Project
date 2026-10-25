"""Typed view of config/rules_v0.yaml. WP4 implements/extends; field names below are contract."""

from pydantic import BaseModel, ConfigDict, Field


class StaleAfterMin(BaseModel):
    kma: int = Field(gt=0)
    airkorea: int = Field(gt=0)
    indoor_manual: int = Field(gt=0)


class RulesConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    rule_version: str = Field(min_length=1)
    ventilate_temp_margin_c: float = Field(gt=0)
    wind_limit_ms: float = Field(gt=0)
    air_grade_block_at: int = Field(gt=0)
    stale_after_min: StaleAfterMin
    recommendation_valid_min: int = Field(gt=0)
