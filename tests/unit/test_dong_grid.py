import csv
import hashlib
import importlib.util
from pathlib import Path

import pytest
from app.domain.regions import CSV_COLUMNS, RegionRegistry
from openpyxl import Workbook, load_workbook

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "build_dong_grid", ROOT / "scripts/build_dong_grid.py"
)
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


def test_full_workbook_matches_csv_and_preserves_source(tmp_path):
    original_hash = hashlib.sha256(builder.SOURCE.read_bytes()).hexdigest()
    generated = tmp_path / "grid.csv"
    count = builder.build(builder.SOURCE, generated)
    registry = RegionRegistry.from_csv(generated)
    assert count == len(registry) and count > 500
    assert generated.read_bytes() == builder.DESTINATION.read_bytes()
    with generated.open(encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream)
        assert reader.fieldnames == CSV_COLUMNS
        output = list(reader)
    assert len({r["dong_code"] for r in output}) == count
    workbook = load_workbook(builder.SOURCE, read_only=True, data_only=True)
    try:
        rows = workbook.active.iter_rows(values_only=True)
        headers = next(rows)
        expected = {}
        for row in rows:
            # Independently select input columns and rows, not the extractor's mapping.
            code = str(row[headers.index("행정구역코드")])
            if code.startswith("41") and row[headers.index("1단계")] == "경기도":
                dong = row[headers.index("3단계")]
                if dong:
                    expected[code] = row
        assert set(expected) == {r["dong_code"] for r in output}
        for code, row in expected.items():
            region = registry.get(code)
            assert region.sido == "경기도"
            assert region.sigungu == row[headers.index("2단계")]
            assert region.eupmyeondong == row[headers.index("3단계")]
            # The source stores some numeric cells as text; the registry is typed.
            assert region.nx == int(row[headers.index("격자 X")])
            assert region.ny == int(row[headers.index("격자 Y")])
            assert region.lon == float(row[headers.index("경도(초/100)")])
            assert region.lat == float(row[headers.index("위도(초/100)")])
        assert registry.get(None) is None
        assert registry.search("경기도", limit=3)
    finally:
        workbook.close()
    assert hashlib.sha256(builder.SOURCE.read_bytes()).hexdigest() == original_hash


def write_workbook(path, rows):
    workbook = Workbook()
    workbook.active.append(list(builder.HEADERS.values()))
    for row in rows:
        workbook.active.append(row)
    workbook.save(path)
    workbook.close()


def test_filter_requires_all_three_conditions(tmp_path):
    source, output = tmp_path / "source.xlsx", tmp_path / "output.csv"
    write_workbook(
        source,
        [
            ["4100000001", "경기도", "시험시", "시험동", 60, 120, 127.123, 37.123],
            ["4100000002", "경기도", "시험시", None, 60, 120, 127, 37],
            ["4100000003", "서울특별시", "시험시", "시험동", 60, 120, 127, 37],
            ["1100000004", "경기도", "시험시", "시험동", 60, 120, 127, 37],
        ],
    )
    assert builder.build(source, output) == 1
    region = RegionRegistry.from_csv(output).get("4100000001")
    assert region.lon == 127.123 and region.lat == 37.123


def test_duplicate_fails_before_output_write(tmp_path):
    source, output = tmp_path / "duplicate.xlsx", tmp_path / "output.csv"
    row = ["4100000001", "경기도", "시험시", "시험동", 60, 120, 127, 37]
    write_workbook(source, [row, row])
    output.write_text("preserved", encoding="utf-8")
    with pytest.raises(ValueError, match="Duplicate dong codes: 4100000001"):
        builder.build(source, output)
    assert output.read_text(encoding="utf-8") == "preserved"


def test_cannot_overwrite_source(tmp_path):
    source = tmp_path / "source.xlsx"
    with pytest.raises(ValueError, match="must not be overwritten"):
        builder.build(source, source)
