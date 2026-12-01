"""격자별 시간 외기 기록 (D-051). 실내온도 추정에 쓰는 최근 72시간 이력."""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "outdoor_hourly",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("nx", sa.Integer(), nullable=False),
        sa.Column("ny", sa.Integer(), nullable=False),
        sa.Column("hour_utc", sa.DateTime(timezone=True), nullable=False),
        sa.Column("temp_c", sa.Float(), nullable=True),
        sa.Column("sky", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("mode", "nx", "ny", "hour_utc"),
    )
    op.create_index("ix_outdoor_hourly_mode", "outdoor_hourly", ["mode"])


def downgrade():
    op.drop_index("ix_outdoor_hourly_mode", table_name="outdoor_hourly")
    op.drop_table("outdoor_hourly")
