"""QA 7-2: scripts/reset_dev_db.py guards and per-mode deletion."""

import os
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

from app.db.models import Base, DongStationMapping, Household
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "reset_dev_db.py"
NOW = datetime(2026, 10, 26, tzinfo=UTC)


def seed(path):
    engine = create_engine(f"sqlite:///{path.as_posix()}")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        for i, mode in enumerate(("live", "demo", "demo")):
            db.add(
                Household(
                    id=f"h{i}",
                    mode=mode,
                    dong_code=None,
                    has_cooling="unknown",
                    heating_type="unknown",
                    housing_type="unknown",
                    created_at=NOW,
                    updated_at=NOW,
                )
            )
        db.add(
            DongStationMapping(
                dong_code="4111574000",
                mode="demo",
                station_name="신풍동",
                coord_system="EPSG:5181",
                source="test",
                resolved_at=NOW,
            )
        )
        db.commit()
    return engine


def run(path, *args, env=None, stdin=""):
    environ = {k: v for k, v in os.environ.items() if k != "APP_ENV"} | (env or {})
    return subprocess.run(
        [sys.executable, str(SCRIPT), "--db", f"sqlite:///{path.as_posix()}", *args],
        input=stdin,
        capture_output=True,
        text=True,
        env=environ | {"PYTHONIOENCODING": "utf-8"},
        timeout=60,
    )


def counts(engine):
    with Session(engine) as db:
        return {
            m: db.scalar(select(func.count()).select_from(Household).where(Household.mode == m))
            for m in ("live", "demo")
        }


def test_refuses_without_development_env(tmp_path):
    db = tmp_path / "x.db"
    engine = seed(db)
    for env in (None, {"APP_ENV": "production"}):
        result = run(db, "--mode", "all", "--yes", env=env)
        assert result.returncode == 2
        assert "Nothing was changed" in result.stdout
    assert counts(engine) == {"live": 1, "demo": 2}


def test_confirmation_required(tmp_path):
    db = tmp_path / "x.db"
    engine = seed(db)
    result = run(db, "--mode", "demo", env={"APP_ENV": "development"}, stdin="no\n")
    assert result.returncode == 1
    assert counts(engine) == {"live": 1, "demo": 2}


def test_deletes_only_chosen_mode_and_keeps_mappings(tmp_path):
    db = tmp_path / "x.db"
    engine = seed(db)
    result = run(db, "--mode", "demo", env={"APP_ENV": "development"}, stdin="demo\n")
    assert result.returncode == 0, result.stdout + result.stderr
    assert counts(engine) == {"live": 1, "demo": 0}
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(DongStationMapping)) == 1
