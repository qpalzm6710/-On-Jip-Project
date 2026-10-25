"""Extract Gyeonggi 읍면동 from the official KMA 2610 grid workbook, without editing it.

Run from the repository: python scripts/build_dong_grid.py
Dependencies: existing openpyxl and the project's domain contracts.
"""

import argparse
import csv
import sys
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

from app.domain.regions import CSV_COLUMNS, Region, RegionRegistry  # noqa: E402

SOURCE = (
    ROOT / "data/reference/기상청41_단기예보 조회서비스_오픈API활용가이드_격자_위경도(2610).xlsx"
)
DESTINATION = ROOT / "data/reference/gyeonggi_dong_grid.csv"
HEADERS = {
    "dong_code": "행정구역코드",
    "sido": "1단계",
    "sigungu": "2단계",
    "eupmyeondong": "3단계",
    "nx": "격자 X",
    "ny": "격자 Y",
    "lon": "경도(초/100)",
    "lat": "위도(초/100)",
}


def extract(source: Path) -> list[Region]:
    workbook = load_workbook(source, read_only=True, data_only=True)
    try:
        rows = workbook.active.iter_rows(values_only=True)
        header = next(rows)
        indices = {key: header.index(label) for key, label in HEADERS.items()}
        regions = []
        seen = set()
        duplicates = set()
        for row in rows:
            values = {key: row[index] for key, index in indices.items()}
            code = str(values["dong_code"] or "").strip()
            if (
                not code.startswith("41")
                or values["sido"] != "경기도"
                or not str(values["eupmyeondong"] or "").strip()
            ):
                continue
            values["dong_code"] = code
            region = Region(**values)
            if code in seen:
                duplicates.add(code)
            seen.add(code)
            regions.append(region)
        if duplicates:
            raise ValueError("Duplicate dong codes: " + ", ".join(sorted(duplicates)))
        if not regions:
            raise ValueError("No Gyeonggi 읍면동 rows found")
        return sorted(regions, key=lambda r: r.dong_code)
    finally:
        workbook.close()


def build(source: Path = SOURCE, destination: Path = DESTINATION) -> int:
    if source.resolve() == destination.resolve():
        raise ValueError("Source workbook must not be overwritten")
    regions = extract(source)
    with destination.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=CSV_COLUMNS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(r.model_dump() for r in regions)
    registry = RegionRegistry.from_csv(destination)
    if len(registry) != len(regions):
        raise ValueError("Registry row count mismatch")
    return len(registry)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--output", type=Path, default=DESTINATION)
    args = parser.parse_args()
    count = build(args.source, args.output)
    print(f"Generated {count} unique 읍면동 rows; duplicates: 0; registry load: OK")
