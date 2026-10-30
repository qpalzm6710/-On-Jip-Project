"""Dong -> nearest AirKorea station mapping check (QA E2).

Usage:
    uv run python scripts/map_stations.py --sample 20 --seed 20261026 [--include 4111574000]

Resolves each dong with the production adapter (grid lon/lat -> EPSG:5181 TM ->
getNearbyMsrstnList -> getMsrstnList) into a throwaway SQLite file, then prints the success
rate and failures as Markdown for docs/STATUS.md. Never prints service keys.
Without AIRKOREA_SERVICE_KEY it only prints the TM conversion for each dong.
"""

import argparse
import asyncio
import random
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from app.db.models import Base  # noqa: E402
from app.domain.enums import Mode  # noqa: E402
from app.domain.regions import RegionRegistry  # noqa: E402
from app.providers.airkorea import AirKoreaProvider, to_tm  # noqa: E402
from app.settings import Settings  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

HAENGGUNG = "4111574000"


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=int, default=20)
    ap.add_argument("--seed", type=int, default=20261026)
    ap.add_argument("--include", action="append", default=[HAENGGUNG])
    args = ap.parse_args()

    s = Settings(APP_MODE="live")  # type: ignore[call-arg]
    registry = RegionRegistry.from_csv(s.region_csv_path)
    codes = sorted(r.dong_code for r in registry._by_code.values())  # noqa: SLF001
    picked = list(dict.fromkeys(args.include))
    picked += random.Random(args.seed).sample([c for c in codes if c not in picked], args.sample)
    regions = [registry.get(c) for c in picked]

    if s.airkorea_service_key is None:
        print("AIRKOREA_SERVICE_KEY not configured: conversion only")
        for r in regions:
            print(f"| {r.dong_code} | {r.label} | {to_tm(r.lon, r.lat)} |")
        return 0

    tmp = Path(tempfile.mkdtemp()) / "mapping.db"
    engine = create_engine(f"sqlite:///{tmp.as_posix()}")
    Base.metadata.create_all(engine)
    air = AirKoreaProvider(
        s.airkorea_service_key,
        session_factory=sessionmaker(engine),
        mode=Mode.LIVE,
        timeout_s=s.http_timeout_s,
    )
    rows, failures = [], []
    try:
        for r in regions:
            result = await air.get_current(r, datetime.now(UTC))
            st = result.station
            if st is not None and (result.error is None or result.error.error_type == "no_data"):
                note = "" if result.error is None else f"값 없음({result.error.result_msg})"
                cells = (r.dong_code, r.label, st.station_name, st.distance_km, note)
                rows.append("| " + " | ".join(str(c) for c in cells) + " |")
            else:
                e = result.error
                failures.append(f"| {r.dong_code} | {r.label} | {e.error_type} | {e.result_msg} |")
    finally:
        await air.aclose()
        engine.dispose()

    total = len(regions)
    ok = len(rows)
    print(f"실행: {datetime.now(UTC).isoformat(timespec='minutes')}, 표본 seed={args.seed}")
    print(f"성공 {ok}/{total} ({ok / total:.0%})\n")
    print("| 행정동 코드 | 행정동 | 측정소 | 거리(km) | 비고 |\n| --- | --- | --- | --- | --- |")
    print("\n".join(rows))
    if failures:
        print("\n| 행정동 코드 | 행정동 | 오류 유형 | 메시지 |\n| --- | --- | --- | --- |")
        print("\n".join(failures))
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
