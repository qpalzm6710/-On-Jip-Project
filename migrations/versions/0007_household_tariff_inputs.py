"""Per-household tariff inputs for the saved-cost estimate (D-030)."""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

COLUMNS = (
    ("monthly_usage_kwh", sa.Float()),
    ("cooling_power_w", sa.Float()),
    ("contract_type", sa.String(16)),
)


def upgrade():
    # nullable: 기존 가구는 값을 모른다. 가정값을 행에 써 넣지 않는다(모름과 입력을 구분해야 한다).
    for name, kind in COLUMNS:
        op.add_column("households", sa.Column(name, kind, nullable=True))


def downgrade():
    for name, _ in reversed(COLUMNS):
        op.drop_column("households", name)
