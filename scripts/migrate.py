"""Apply migrations before deployment; never print connection details or exception text."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from app.db.session import create_database, migrate_database  # noqa: E402
from app.settings import Settings  # noqa: E402


def main():
    engine = None
    try:
        settings = Settings()
        engine, _ = create_database(settings.database_url, settings=settings)
        before, after = migrate_database(engine)
        print(f"revision: {','.join(before) or 'base'} -> {','.join(after) or 'base'}")
        return 0
    except Exception:
        # Driver and settings errors can include passwords/hosts. Do not echo them.
        print(
            "Migration failed. Check server configuration and database availability.",
            file=sys.stderr,
        )
        return 1
    finally:
        if engine is not None:
            engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
