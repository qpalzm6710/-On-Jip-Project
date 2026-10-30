"""Participation codes for live sign-in; sessions remember the code they came from."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "participation_codes",
        sa.Column("id", sa.String(length=40), nullable=False),
        sa.Column("mode", sa.String(length=8), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("household_id", sa.String(length=40), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["household_id"], ["households.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code_hash"),
    )
    op.create_index(
        op.f("ix_participation_codes_mode"), "participation_codes", ["mode"], unique=False
    )
    op.create_index(
        op.f("ix_participation_codes_household_id"),
        "participation_codes",
        ["household_id"],
        unique=False,
    )
    with op.batch_alter_table("sessions") as batch:
        batch.add_column(sa.Column("code_id", sa.String(length=40), nullable=True))
        batch.create_foreign_key("fk_sessions_code_id", "participation_codes", ["code_id"], ["id"])


def downgrade():
    with op.batch_alter_table("sessions") as batch:
        batch.drop_constraint("fk_sessions_code_id", type_="foreignkey")
        batch.drop_column("code_id")
    op.drop_index(op.f("ix_participation_codes_household_id"), table_name="participation_codes")
    op.drop_index(op.f("ix_participation_codes_mode"), table_name="participation_codes")
    op.drop_table("participation_codes")
