"""건물을 연결하지 않은 가구의 실내온도 추정 입력: 준공연도·연식 구간·최상층 여부 (D-068)."""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("households", sa.Column("built_year", sa.Integer(), nullable=True))
    op.add_column("households", sa.Column("built_era", sa.String(1), nullable=True))
    op.add_column("households", sa.Column("is_top_floor", sa.String(16), nullable=True))


def downgrade():
    op.drop_column("households", "is_top_floor")
    op.drop_column("households", "built_era")
    op.drop_column("households", "built_year")
