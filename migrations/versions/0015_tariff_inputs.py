"""요금 계산 입력: 검침일, 복지할인 금액, 지난달 요금, 이번 달 목표 (D-053). 모두 NULL 가능."""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

COLUMNS = ("meter_reading_day", "bill_discount_won", "last_bill_won", "monthly_budget_won")


def upgrade():
    for name in COLUMNS:
        op.add_column("households", sa.Column(name, sa.Integer(), nullable=True))


def downgrade():
    for name in reversed(COLUMNS):
        op.drop_column("households", name)
