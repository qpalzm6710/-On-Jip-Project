"""뽀송 캐시 원장 (D-034)."""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade():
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


def downgrade():
    op.drop_table("point_ledger")
