"""Live smoke check for KMA / AirKorea adapters (design 19.10, prompt section 8).

Usage:
    uv run python scripts/live_smoke.py --dong 4111156000

Calls each provider once, then again for the same dong to confirm cache hits (no extra HTTP
calls). Prints values, observation times, station name and classified error types.
Never prints service keys.
"""

import argparse
import asyncio
import sys
import tempfile
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from app.db.models import Base  # noqa: E402
from app.domain.enums import Mode  # noqa: E402
from app.domain.regions import RegionRegistry  # noqa: E402
from app.providers.airkorea import AirKoreaProvider  # noqa: E402
from app.providers.base import ProviderCallRecord  # noqa: E402
from app.providers.kma import KmaWeatherProvider  # noqa: E402
from app.settings import Settings  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

KST = timezone(timedelta(hours=9))  # Asia/Seoul, no DST; Windows lacks tzdata
KST_FMT = "%Y-%m-%d %H:%M KST"


def fmt_time(dt: datetime | None) -> str:
    if dt is None:
        return "-"
    return dt.astimezone(KST).strftime(KST_FMT)


def show(title: str, result) -> None:
    print(f"\n== {title} (cache_hit={result.cache_hit})")
    if getattr(result, "station", None):
        print(f"  station: {result.station.station_name} ({result.station.mapping_source})")
    if getattr(result, "grid", None):
        print(f"  grid: nx={result.grid.nx} ny={result.grid.ny}")
    for key, v in result.values.items():
        print(
            f"  {key.value:<13} value={v.value!s:<8} unit={v.unit:<6} quality={v.quality.value:<8}"
            f" observed={fmt_time(v.observed_at)} fetched={fmt_time(v.fetched_at)}"
        )
    if result.error:
        e = result.error
        print(f"  ERROR type={e.error_type.value} code={e.result_code} msg={e.result_msg}")
        print(f"        at={e.occurred_at.isoformat()} http={e.http_status}")


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dong", required=True, help="행정동 코드 (gyeonggi_dong_grid.csv)")
    args = ap.parse_args()

    s = Settings(APP_MODE="live")  # type: ignore[call-arg]
    print(f"KMA key configured: {s.kma_service_key is not None}")
    print(f"AirKorea key configured: {s.airkorea_service_key is not None}")
    region = RegionRegistry.from_csv(s.region_csv_path).get(args.dong)
    if region is None:
        print(f"unknown dong code: {args.dong}")
        return 2
    print(f"region: {region.label} ({region.dong_code})")

    calls: list[ProviderCallRecord] = []
    tmp = Path(tempfile.mkdtemp()) / "smoke.db"
    engine = create_engine(f"sqlite:///{tmp.as_posix()}")
    Base.metadata.create_all(engine)
    sf = sessionmaker(engine)

    kma = KmaWeatherProvider(
        s.kma_service_key,
        mode=Mode.LIVE,
        available_after_min=s.kma_ncst_available_after_min,
        timeout_s=s.http_timeout_s,
        recorder=calls.append,
    )
    air = AirKoreaProvider(
        s.airkorea_service_key,
        session_factory=sf,
        mode=Mode.LIVE,
        timeout_s=s.http_timeout_s,
        recorder=calls.append,
    )
    try:
        now = datetime.now(UTC)
        show("KMA getUltraSrtNcst #1", await kma.get_current(region, now))
        show("AirKorea #1", await air.get_current(region, now))
        n_first = len(calls)
        show("KMA #2 (same dong)", await kma.get_current(region, datetime.now(UTC)))
        show("AirKorea #2 (same dong)", await air.get_current(region, datetime.now(UTC)))
        n_second = len(calls) - n_first
    finally:
        await kma.aclose()
        await air.aclose()

    print("\n== provider calls")
    for c in calls:
        print(
            f"  {c.provider}.{c.operation} ok={c.success} http={c.http_status}"
            f" err={c.error_type} code={c.result_code} key={c.cache_key}"
        )
    print(f"first round HTTP calls: {n_first}, second round HTTP calls: {n_second}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
