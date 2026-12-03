"""아침 옷차림 알림을 켰는지 (F-013, D-080). NULL = 꺼짐(가구가 켜야 보낸다)."""

import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("households", sa.Column("notify_outfit", sa.Boolean(), nullable=True))


def downgrade():
    op.drop_column("households", "notify_outfit")
