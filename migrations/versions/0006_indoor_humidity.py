"""Indoor relative humidity for the dew-point ventilation gate (D-029)."""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    # nullable: 기존 관측은 습도를 모른다. 0이나 임의 값으로 채우지 않는다.
    op.add_column("indoor_observations", sa.Column("humidity_pct", sa.Float(), nullable=True))


def downgrade():
    op.drop_column("indoor_observations", "humidity_pct")
