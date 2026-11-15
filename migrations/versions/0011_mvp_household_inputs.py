"""가입 문항(D-037·D-038)과 끈적함 체감(D-036) 열 추가.

모두 비워 둘 수 있는 열이다. 기존 가구에 가정값을 채우지 않는다(NULL = 답하지 않음).
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None

HOUSEHOLD_COLUMNS = (
    ("pays_electricity_separately", sa.String(16)),
    ("floor", sa.Integer()),
    ("window_direction", sa.String(2)),
    ("building_id", sa.String(40)),
)


def upgrade():
    for name, type_ in HOUSEHOLD_COLUMNS:
        op.add_column("households", sa.Column(name, type_, nullable=True))
    op.add_column("indoor_observations", sa.Column("stickiness", sa.String(8), nullable=True))


def downgrade():
    op.drop_column("indoor_observations", "stickiness")
    for name, _ in reversed(HOUSEHOLD_COLUMNS):
        op.drop_column("households", name)
