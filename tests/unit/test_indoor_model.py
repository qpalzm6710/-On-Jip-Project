"""실내온도 예측식의 서버 구현이 모델 원본의 검증용 입력과 같은 값을 내는지 (F-013 AC-1)."""

import json
from pathlib import Path

import pytest
from app.indoor_model import HourInput, IndoorModel, IndoorModelError, era_code

ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ROOT / "data" / "reference" / "indoor_model"
VECTORS = json.loads(
    (ROOT / "data" / "fixtures" / "indoor_model" / "test_vectors.json").read_text(encoding="utf-8")
)


@pytest.fixture(scope="module")
def model():
    return IndoorModel(MODEL_DIR / "model.json", MODEL_DIR / "solar_table.json")


def _history(raw):
    return [HourInput(**h) for h in raw]


@pytest.mark.parametrize("vector", VECTORS, ids=lambda v: v["input"]["scenario"])
def test_matches_reference_vectors(model, vector):
    i = vector["input"]
    value, plus_minus = model.predict_now(
        i["era"], i["floor"], i["window_dir"], i["scenario"], _history(i["history"])
    )
    assert value == pytest.approx(vector["expected"]["indoor_c"], abs=0.05)
    assert plus_minus == pytest.approx(vector["expected"]["plus_minus_c"], abs=0.05)


def test_needs_72_hours_of_history(model):
    i = VECTORS[1]["input"]
    with pytest.raises(IndoorModelError) as error:
        model.predict_now(
            i["era"], i["floor"], i["window_dir"], i["scenario"], _history(i["history"][-72:])
        )
    assert error.value.reason == "INSUFFICIENT_HISTORY"


def test_out_of_season_is_refused(model):
    history = [
        HourInput(month=10, day=1, hour=h % 24, temp_c=20.0, cloud_tenths=5.0) for h in range(80)
    ]
    with pytest.raises(IndoorModelError) as error:
        model.predict_now("C", "middle", "S", "NOAC_NIGHTVENT", history)
    assert error.value.reason == "OUT_OF_SEASON"


@pytest.mark.parametrize("floor,direction", [("basement", "S"), ("middle", "SE")])
def test_unsupported_home_is_refused(model, floor, direction):
    i = VECTORS[1]["input"]
    with pytest.raises(IndoorModelError) as error:
        model.predict_now("C", floor, direction, "NOAC_NIGHTVENT", _history(i["history"]))
    assert error.value.reason == "UNSUPPORTED_BUILDING"


def test_era_boundaries():
    assert [era_code(y) for y in (1990, 1991, 2000, 2001, 2009, 2010, 2017, 2018)] == list(
        "ABBCCDDE"
    )
