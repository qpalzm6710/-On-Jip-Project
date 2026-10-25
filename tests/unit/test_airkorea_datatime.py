from datetime import UTC, datetime

import pytest
from app.providers.airkorea import _parse_data_time


def test_regular_kst_to_utc():
    assert _parse_data_time("2026-10-26 10:00") == datetime(2026, 10, 26, 1, 0, tzinfo=UTC)


def test_hour_ending_midnight_rolls_to_next_day_across_year_end():
    assert _parse_data_time("2026-12-31 24:00") == datetime(2026, 12, 31, 15, 0, tzinfo=UTC)


def test_garbage_rejected():
    with pytest.raises(ValueError):
        _parse_data_time("2026-10-26 25:00")
