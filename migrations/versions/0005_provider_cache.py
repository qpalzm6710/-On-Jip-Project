"""Shared provider observations and bounded loading leases."""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "provider_cache",
        sa.Column("key", sa.String(256), primary_key=True),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=True),
        sa.Column("observed_at", sa.DateTime(timezone=True)),
        sa.Column("fetched_at", sa.DateTime(timezone=True)),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("lock_owner", sa.String(32)),
        sa.Column("lock_expires_at", sa.DateTime(timezone=True)),
    )


def downgrade():
    op.drop_table("provider_cache")
