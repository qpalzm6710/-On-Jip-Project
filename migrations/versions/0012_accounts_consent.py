"""회원 계정과 동의 기록 (D-050).

accounts: 아이디 + 비밀번호 해시. consent_records: 동의·철회를 쌓는 기록.
sessions.account_id: 계정으로 연 세션. 기존 참여 코드 세션은 그대로 쓴다.
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "accounts",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("login_id", sa.String(32), nullable=False),
        sa.Column("password_hash", sa.String(200), nullable=False),
        sa.Column("household_id", sa.String(40), sa.ForeignKey("households.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("mode", "login_id"),
    )
    op.create_index("ix_accounts_mode", "accounts", ["mode"])
    op.create_index("ix_accounts_household_id", "accounts", ["household_id"])
    op.create_table(
        "consent_records",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("account_id", sa.String(40), sa.ForeignKey("accounts.id"), nullable=False),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("agreed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_consent_records_mode", "consent_records", ["mode"])
    op.create_index(
        "ix_consent_records_account_kind", "consent_records", ["account_id", "kind", "created_at"]
    )
    with op.batch_alter_table("sessions") as batch:
        batch.add_column(sa.Column("account_id", sa.String(40), nullable=True))
        batch.create_foreign_key("fk_sessions_account_id", "accounts", ["account_id"], ["id"])


def downgrade():
    with op.batch_alter_table("sessions") as batch:
        batch.drop_constraint("fk_sessions_account_id", type_="foreignkey")
        batch.drop_column("account_id")
    op.drop_index("ix_consent_records_account_kind", table_name="consent_records")
    op.drop_index("ix_consent_records_mode", table_name="consent_records")
    op.drop_table("consent_records")
    op.drop_index("ix_accounts_household_id", table_name="accounts")
    op.drop_index("ix_accounts_mode", table_name="accounts")
    op.drop_table("accounts")
