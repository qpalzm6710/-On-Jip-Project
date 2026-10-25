"""Rule engine v0 (design 19.5). WP4 implements. Signature is a master-owned contract."""

from datetime import datetime
from pathlib import Path

from app.domain.env import EnvironmentSnapshot, IndoorReading
from app.domain.recommendation import DemoFlags, RecommendationDraft

from .config import RulesConfig


def load_rules(path: Path) -> RulesConfig:
    """Load and validate config/rules_v0.yaml."""
    raise NotImplementedError


def evaluate(
    snapshot: EnvironmentSnapshot,
    indoor: IndoorReading | None,
    rules: RulesConfig,
    now: datetime,
    demo_flags: DemoFlags | None = None,
) -> RecommendationDraft:
    """Pure function. Quality checks happen before any condition comparison.

    Must raise ValueError if demo_flags is given while snapshot.mode is live.
    """
    raise NotImplementedError
