"""실내 공기온도 추정 예측식 (F-013).

팀 데이터 담당이 EnergyPlus로 수원 아파트의 방 하나를 미리 계산하고, 그 결과를 선형 예측식으로
줄인 것을 서버 언어로 옮겼다.
원본: 모델링 묶음 `realtime_model/predict.py`·`surrogate.py` (2026-11-18).
서버에 EnergyPlus나 numpy를 두지 않는다.
계수와 맑은 날 일사 표는 `data/reference/indoor_model/`에 있다.

이 값은 **추정**이다.
- 계수의 `rmse_holdout`은 예측식이 시뮬레이션을 따라가는 오차이며 실제 집과의 오차가 아니다.
- 6월 1일~9월 30일, 아파트 중간층·최상층, 창 방향 4방위(S/E/W/N)만 계산한다.
- 예측할 시각 앞의 외기 이력이 72시간 있어야 한다.
- 이 모듈은 숫자만 계산한다. 화면에 숫자로 보일지, 어느 판단에 쓸지는 부르는 쪽이 정한다.
"""

import json
import math
from dataclasses import dataclass
from pathlib import Path

LAGS_NEEDED = 72
FREE_SCENARIOS = ("NOAC_CLOSED", "NOAC_NIGHTVENT", "NOAC_BLIND_NIGHTVENT")
AC_SETPOINTS = {"AC26": 26.0, "AC28": 28.0}
FLOORS = {"middle": "중간층", "top": "최상층"}
DIRECTIONS = ("S", "E", "W", "N")
# 기상청 하늘상태 코드(1 맑음, 3 구름많음, 4 흐림) → 운량(0~10). 원본과 같은 값이다.
SKY_TO_TENTHS = {1: 1.0, 3: 7.0, 4: 10.0}
_DAY0 = {6: 0, 7: 30, 8: 61, 9: 92}
_AC_WINDOW = 36


class IndoorModelError(ValueError):
    """계산할 수 없는 입력. `reason`은 F-013의 사유 코드다."""

    def __init__(self, reason: str, message: str):
        super().__init__(message)
        self.reason = reason


@dataclass(frozen=True)
class HourInput:
    month: int
    day: int
    hour: int  # 0~23, 'h시~h+1시' 구간
    temp_c: float
    cloud_tenths: float  # 0~10


@dataclass(frozen=True)
class Series:
    indoor_c: list[float | None]  # 앞쪽 계산 불가 구간은 None
    rmse_c: float
    valid_from_index: int


def era_code(approval_year: int) -> str:
    """사용승인연도 → 모델의 준공연대 구간 A~E."""
    if approval_year <= 1990:
        return "A"
    if approval_year <= 2000:
        return "B"
    if approval_year <= 2009:
        return "C"
    if approval_year <= 2017:
        return "D"
    return "E"


def _lag_mean(x: list[float], lo: int, hi: int) -> list[float | None]:
    """t-hi … t-lo 시점의 평균. 앞부분은 None."""
    n = len(x)
    cs = [0.0]
    for v in x:
        cs.append(cs[-1] + v)
    width = hi - lo + 1
    return [None if t < hi else (cs[t - lo + 1] - cs[t - hi]) / width for t in range(n)]


class IndoorModel:
    def __init__(self, model_path: Path, solar_path: Path):
        self._m = json.loads(model_path.read_text(encoding="utf-8"))
        solar = json.loads(solar_path.read_text(encoding="utf-8"))
        self._beam = solar["beam"]
        self._gh = solar["gh"]

    def _features(self, window_dir: str, history: list[HourInput]) -> list[list[float] | None]:
        temps, beam, gh, hours = [], [], [], []
        for h in history:
            if h.month not in _DAY0:
                raise IndoorModelError("OUT_OF_SEASON", "6월 1일~9월 30일만 계산한다")
            day = _DAY0[h.month] + h.day - 1
            c = min(max(h.cloud_tenths, 0.0), 10.0) / 10.0
            temps.append(float(h.temp_c))
            beam.append(self._beam[window_dir][day][h.hour] * (1 - c) ** 1.5)
            gh.append(self._gh[day][h.hour] * (1 - 0.75 * c**3.4))
            hours.append(h.hour)
        cols = [
            temps,
            _lag_mean(temps, 1, 3),
            _lag_mean(temps, 4, 6),
            _lag_mean(temps, 7, 12),
            _lag_mean(temps, 13, 24),
            _lag_mean(temps, 25, 48),
            _lag_mean(temps, 49, 72),
            beam,
            _lag_mean(beam, 1, 3),
            _lag_mean(beam, 4, 12),
            gh,
            _lag_mean(gh, 1, 3),
            _lag_mean(gh, 4, 12),
            [math.sin(2 * math.pi * h / 24) for h in hours],
            [math.cos(2 * math.pi * h / 24) for h in hours],
            [math.sin(4 * math.pi * h / 24) for h in hours],
            [math.cos(4 * math.pi * h / 24) for h in hours],
        ]
        rows: list[list[float] | None] = []
        for t in range(len(history)):
            row = [col[t] for col in cols]
            rows.append(None if any(v is None for v in row) else row)
        return rows

    def _free(self, key: str, rows) -> tuple[list[float | None], float]:
        f = self._m["free"].get(key)
        if f is None:
            raise IndoorModelError("UNSUPPORTED_BUILDING", f"모델에 없는 조건: {key}")
        mean, std, w = f["mean"], f["std"], f["w"]
        out = [
            None
            if row is None
            else w[0]
            + sum((x - mu) / sd * wi for x, mu, sd, wi in zip(row, mean, std, w[1:], strict=True))
            for row in rows
        ]
        return out, f["rmse_holdout"]

    def predict_series(
        self,
        era: str,
        floor: str,
        window_dir: str,
        scenario: str,
        history: list[HourInput],
        ac_on: list[bool] | None = None,
    ) -> Series:
        if floor not in FLOORS or window_dir not in DIRECTIONS:
            raise IndoorModelError("UNSUPPORTED_BUILDING", "아파트 중간층·최상층, 4방위만 계산한다")
        fl = FLOORS[floor]
        rows = self._features(window_dir, history)
        n = len(history)
        skip = LAGS_NEEDED
        if scenario in FREE_SCENARIOS:
            pred, rmse = self._free(f"{era}|{fl}|{window_dir}|{scenario}", rows)
            return Series([None] * min(skip, n) + pred[skip:], rmse, skip)
        if scenario in AC_SETPOINTS:
            setpoint = AC_SETPOINTS[scenario]
            free, _ = self._free(f"{era}|{fl}|{window_dir}|NOAC_CLOSED", rows)
            out: list[float | None] = [None] * n
            start = max(skip, n - _AC_WINDOW - 1) if n > skip + _AC_WINDOW else skip
            if start < n:
                k0, k1 = self._m["ac_k"][f"{era}|{fl}|{window_dir}"]
                y = min(free[start], setpoint)
                out[start] = y
                for t in range(start + 1, n):
                    hour = history[t].hour
                    on = ac_on[t] if ac_on is not None else (hour < 7 or hour >= 18)
                    if on:
                        y = min(free[t], setpoint)
                    else:
                        y = y + (k1 if hour == 7 else k0) * (free[t] - y)
                    out[t] = y
            rmse = self._m["ac_rmse_holdout"][f"{era}|{fl}|{window_dir}|{scenario}"]
            return Series(out, rmse, start)
        raise IndoorModelError("UNSUPPORTED_SCENARIO", f"지원하지 않는 시나리오: {scenario}")

    def predict_now(
        self, era, floor, window_dir, scenario, history, ac_on=None
    ) -> tuple[float, float]:
        """(지금 추정 실내 온도 ℃, ± 범위 ℃).

        범위는 예측식이 시뮬레이션을 따라가는 오차의 1.96배다.
        """
        series = self.predict_series(era, floor, window_dir, scenario, history, ac_on)
        value = series.indoor_c[-1] if series.indoor_c else None
        if value is None:
            raise IndoorModelError("INSUFFICIENT_HISTORY", "외기 이력이 72시간보다 적다")
        return round(value, 1), round(1.96 * series.rmse_c, 1)
