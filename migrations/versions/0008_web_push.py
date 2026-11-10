"""Web Push subscriptions and the notification baseline log (D-031)."""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "push_subscriptions",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("household_id", sa.String(40), sa.ForeignKey("households.id"), nullable=False),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("endpoint", sa.String(2048), nullable=False, unique=True),
        sa.Column("p256dh", sa.String(256), nullable=False),
        sa.Column("auth", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_push_subscriptions_household_id", "push_subscriptions", ["household_id"])
    op.create_index("ix_push_subscriptions_mode", "push_subscriptions", ["mode"])
    op.create_index("ix_push_subscriptions_checked_at", "push_subscriptions", ["checked_at"])
    op.create_table(
        "notification_events",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("household_id", sa.String(40), sa.ForeignKey("households.id"), nullable=False),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column(
            "recommendation_id", sa.String(40), sa.ForeignKey("recommendations.id"), nullable=True
        ),
        sa.Column("action_code", sa.String(32), nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("reason", sa.String(24), nullable=False),
        sa.Column("delivered", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("notify_version", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_notification_events_mode", "notification_events", ["mode"])
    op.create_index(
        "ix_notification_events_household_created",
        "notification_events",
        ["household_id", "created_at"],
    )


def downgrade():
    op.drop_table("notification_events")
    op.drop_table("push_subscriptions")
