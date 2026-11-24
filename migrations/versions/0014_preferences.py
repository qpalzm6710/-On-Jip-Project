"""가구별 알림·환기 설정과 변경 기록 (D-052). 열은 모두 비워 둘 수 있다(NULL = 기본값)."""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None

COLUMNS = (
    ("notify_recommendation", sa.Boolean()),
    ("notify_living", sa.Boolean()),
    ("quiet_enabled", sa.Boolean()),
    ("quiet_start", sa.String(5)),
    ("quiet_end", sa.String(5)),
    ("vent_start_c", sa.Float()),
    ("vent_suggestion_dismissed_at", sa.DateTime(timezone=True)),
)


def upgrade():
    for name, type_ in COLUMNS:
        op.add_column("households", sa.Column(name, type_, nullable=True))
    op.create_table(
        "preference_events",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("household_id", sa.String(40), sa.ForeignKey("households.id"), nullable=False),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("field", sa.String(32), nullable=False),
        sa.Column("old_value", sa.String(32), nullable=True),
        sa.Column("new_value", sa.String(32), nullable=True),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("basis_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_preference_events_household_id", "preference_events", ["household_id"])
    op.create_index("ix_preference_events_mode", "preference_events", ["mode"])


def downgrade():
    op.drop_index("ix_preference_events_mode", table_name="preference_events")
    op.drop_index("ix_preference_events_household_id", table_name="preference_events")
    op.drop_table("preference_events")
    for name, _ in reversed(COLUMNS):
        op.drop_column("households", name)
