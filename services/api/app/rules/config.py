"""Typed view of config/rules_v0.yaml. WP4 implements/extends; field names below are contract."""

from pydantic import BaseModel


class StaleAfterMin(BaseModel):
    kma: int
    airkorea: int
    indoor_manual: int


class RulesConfig(BaseModel):
    rule_version: str
    ventilate_temp_margin_c: float
    wind_limit_ms: float
    air_grade_block_at: int
    stale_after_min: StaleAfterMin
    recommendation_valid_min: int
