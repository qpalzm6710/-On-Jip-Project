"""QA 2026-10-26: recommendation outcome/status/comfort (X1, X4)."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("recommendations") as batch:
        batch.add_column(sa.Column("outcome", sa.String(length=16), nullable=True))
        batch.add_column(sa.Column("secondary_action", sa.String(length=32), nullable=True))
        batch.add_column(
            sa.Column("status", sa.String(length=16), nullable=False, server_default="active")
        )
        batch.add_column(sa.Column("comfort_json", sa.JSON(), nullable=True))
    # Rows written by rules v0 get the outcome their action code implied.
    op.execute(
        "UPDATE recommendations SET outcome = CASE action_code "
        "WHEN 'CHECK_COMFORT' THEN 'hold' WHEN 'KEEP_SETTING' THEN 'no_match' "
        "ELSE 'advice' END"
    )
    with op.batch_alter_table("recommendations") as batch:
        batch.alter_column("outcome", existing_type=sa.String(length=16), nullable=False)


def downgrade():
    with op.batch_alter_table("recommendations") as batch:
        batch.drop_column("comfort_json")
        batch.drop_column("status")
        batch.drop_column("secondary_action")
        batch.drop_column("outcome")
