"""가구 위치(선택, 약 100m 단위로 뭉갠 좌표) (D-035)."""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

COLUMNS = ("loc_lat", "loc_lon")


def upgrade():
    # nullable: 위치는 선택 입력이다. 기존 가구는 '설정 안 함'이며 동네 대표점으로 채우지 않는다.
    for name in COLUMNS:
        op.add_column("households", sa.Column(name, sa.Float(), nullable=True))


def downgrade():
    for name in reversed(COLUMNS):
        op.drop_column("households", name)
