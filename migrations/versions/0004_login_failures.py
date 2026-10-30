"""Wrong participation codes live in the DB, so locks survive restarts and serverless instances."""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "login_failures",
        sa.Column("id", sa.String(length=40), nullable=False),
        sa.Column("mode", sa.String(length=8), nullable=False),
        sa.Column("key_hash", sa.String(length=64), nullable=False),
        sa.Column("failed_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_login_failures_mode"), "login_failures", ["mode"], unique=False)
    op.create_index(
        "ix_login_failures_key_failed_at", "login_failures", ["key_hash", "failed_at"], unique=False
    )


def downgrade():
    op.drop_index("ix_login_failures_key_failed_at", table_name="login_failures")
    op.drop_index(op.f("ix_login_failures_mode"), table_name="login_failures")
    op.drop_table("login_failures")
