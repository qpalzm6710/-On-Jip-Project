"""가이드(투어)를 본 시각을 계정에, 이번 달 지금까지 쓴 요금을 가구에 둔다 (D-088, D-089).

모두 NULL 을 허용한다. NULL = 아직 보지 않음 / 입력하지 않음. 기존 자료는 그대로다.
"""

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("accounts", sa.Column("tour_seen_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("households", sa.Column("bill_so_far_won", sa.Integer(), nullable=True))
    op.add_column("households", sa.Column("bill_so_far_on", sa.Date(), nullable=True))


def downgrade():
    op.drop_column("households", "bill_so_far_on")
    op.drop_column("households", "bill_so_far_won")
    op.drop_column("accounts", "tour_seen_at")
