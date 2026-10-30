r"""Development DB cleanup (QA 7-2): remove test households and everything they created.

Usage (bash; PowerShell: $env:APP_ENV="development"; uv run python ...):
    APP_ENV=development uv run python scripts/reset_dev_db.py --db sqlite:///./onjip_live.db \
        --mode live

Refuses to run unless APP_ENV is development (dev/local also accepted) and only accepts SQLite
files. Asks for confirmation (type the mode name) unless --yes is given. The schema, Alembic
version and the dong -> station mapping cache are kept unless --include-mappings is given.
Rows are deleted only for the chosen mode, so a shared live/demo file can be cleaned per mode.
"""

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from app.db.models import (  # noqa: E402
    ActionEvent,
    ComfortFeedback,
    DongStationMapping,
    EnvironmentSnapshotRow,
    Household,
    IndoorObservation,
    LoginFailure,
    ParticipationCode,
    ProviderCallLog,
    RecommendationRow,
    RegionContextRow,
    Session,
)
from sqlalchemy import create_engine, delete, func, select  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

DEV_ENVS = {"development", "dev", "local"}
# Children first (foreign keys).
TABLES = (
    ActionEvent,
    ComfortFeedback,
    RecommendationRow,
    IndoorObservation,
    EnvironmentSnapshotRow,
    Session,
    ParticipationCode,
    Household,
    ProviderCallLog,
    RegionContextRow,
    LoginFailure,
)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--db", required=True, help="SQLAlchemy SQLite URL, e.g. sqlite:///./onjip.db")
    ap.add_argument("--mode", required=True, choices=["live", "demo", "all"])
    ap.add_argument("--include-mappings", action="store_true", help="also clear station mappings")
    ap.add_argument("--yes", action="store_true", help="skip the confirmation question")
    args = ap.parse_args()

    env = os.environ.get("APP_ENV", "").strip().lower()
    if env not in DEV_ENVS:
        print("APP_ENV must be 'development' to reset a database. Nothing was changed.")
        return 2
    url = make_url(args.db)
    if url.get_backend_name() != "sqlite" or not url.database:
        print("Only SQLite database files can be reset with this script. Nothing was changed.")
        return 2
    if not Path(url.database).is_file():
        print(f"No database file at {url.database}. Nothing was changed.")
        return 2

    engine = create_engine(url)
    modes = ["live", "demo"] if args.mode == "all" else [args.mode]
    tables = (*TABLES, DongStationMapping) if args.include_mappings else TABLES
    with engine.connect() as conn:
        counts = {
            t.__tablename__: conn.scalar(
                select(func.count()).select_from(t).where(t.mode.in_(modes))
            )
            for t in tables
        }
    print(f"Database: {url.database}  mode: {', '.join(modes)}")
    for name, n in counts.items():
        print(f"  {name}: {n} rows")
    if not args.yes:
        answer = input(f"Delete these rows? Type '{args.mode}' to confirm: ").strip()
        if answer != args.mode:
            print("Cancelled. Nothing was changed.")
            return 1
    with engine.begin() as conn:
        for t in tables:
            conn.execute(delete(t).where(t.mode.in_(modes)))
    engine.dispose()
    print(f"Deleted {sum(counts.values())} rows.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
