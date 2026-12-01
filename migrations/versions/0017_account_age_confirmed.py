"""가입 때 만 14세 이상 확인 시각 (D-066). 기존 계정은 NULL 로 둔다."""

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "accounts", sa.Column("age_confirmed_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade():
    op.drop_column("accounts", "age_confirmed_at")
