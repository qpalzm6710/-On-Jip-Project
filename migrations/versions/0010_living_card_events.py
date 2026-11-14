"""뽀송 캐시 폐지, 생활 카드 '했어요' 기록 분리 (D-035).

point_ledger 의 생활 카드 행(kind='living')은 '했어요' 기록이기도 했으므로 새 표로 옮긴 뒤
point_ledger 를 지운다. 4단계 권고의 '했어요'는 원래부터 action_events 에 있어 옮길 것이 없다.

되돌리면 point_ledger 는 빈 표로 다시 만들어진다(포인트 값은 되살리지 않는다).
"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "living_card_events",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("household_id", sa.String(40), sa.ForeignKey("households.id"), nullable=False),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("kst_date", sa.String(10), nullable=False),
        sa.Column("living_version", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("household_id", "code", "kst_date"),
    )
    op.create_index("ix_living_card_events_mode", "living_card_events", ["mode"])
    op.create_index(
        "ix_living_card_events_household_created",
        "living_card_events",
        ["household_id", "created_at"],
    )
    # source_key = "living:<code>:<YYYY-MM-DD>" — 날짜는 끝 10자리다. SQLite·Postgres 공통 SQL.
    op.execute(
        "INSERT INTO living_card_events "
        "(id, household_id, mode, code, kst_date, living_version, created_at) "
        "SELECT id, household_id, mode, code, "
        "substr(source_key, length(source_key) - 9, 10), "
        "substr('migrated-from:' || points_version, 1, 64), created_at "
        "FROM point_ledger WHERE kind = 'living'"
    )
    op.drop_table("point_ledger")


def downgrade():
    op.create_table(
        "point_ledger",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("household_id", sa.String(40), sa.ForeignKey("households.id"), nullable=False),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("source_key", sa.String(120), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("points", sa.Integer(), nullable=False),
        sa.Column(
            "recommendation_id", sa.String(40), sa.ForeignKey("recommendations.id"), nullable=True
        ),
        sa.Column("points_version", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("household_id", "source_key"),
    )
    op.create_index("ix_point_ledger_mode", "point_ledger", ["mode"])
    op.create_index(
        "ix_point_ledger_household_created", "point_ledger", ["household_id", "created_at"]
    )
    op.drop_table("living_card_events")
