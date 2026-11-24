"""한국전력 주택용 전기요금 계산 (D-028).

주택용 전기요금은 단순 단가 곱셈이 아니라 누진 구조다. 같은 1kWh를 아껴도 가구가 몇 단계에
있느냐에 따라 절감액이 크게 달라진다(하계 저압 2단계 214.6원 vs 3단계 307.3원). 그래서
'아낀 금액'은 **한계비용**으로 계산한다.

    절감액 = 요금(실제 사용량 + 아낀 사용량) − 요금(실제 사용량)

요금표와 세율은 모두 `config/report_v1.yaml` 의 `kepco:` 아래에만 둔다. 코드에 숫자를 쓰지
않는다(AGENTS.md 6). 요금표는 해마다 바뀌므로 `source` 와 `effective_from` 을 함께 적는다.

계산 순서 (명세 2.1절):
    전기요금계 = 기본요금 + 전력량요금 + 기후환경요금 + 연료비조정요금
    부가가치세 = 전기요금계 × 10%        (원 단위 반올림)
    전력산업기반기금 = 전기요금계 × 기금률 (10원 미만 절사, 기금률은 설정값)
    청구금액 = (전기요금계 + 부가세 + 기금)  (10원 미만 절사)
"""

import math
from calendar import monthrange
from datetime import date, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

ContractType = Literal["low_voltage", "high_voltage"]


class TariffStep(BaseModel):
    model_config = ConfigDict(extra="forbid")

    limit_kwh: float | None = Field(default=None, gt=0)  # None = 상한 없음(마지막 구간)
    low_voltage: float = Field(gt=0)  # 주택용 저압 단가 (원/kWh)
    high_voltage: float = Field(gt=0)  # 주택용 고압 단가 (원/kWh)

    def rate(self, contract: ContractType) -> float:
        return self.low_voltage if contract == "low_voltage" else self.high_voltage


class SeasonTariff(BaseModel):
    model_config = ConfigDict(extra="forbid")

    steps: list[TariffStep] = Field(min_length=1)
    # 구간별 기본요금(원/가구). 계약 종류마다 다르므로 따로 둔다.
    base_fee_low_voltage: list[int] = Field(min_length=1)
    base_fee_high_voltage: list[int] = Field(min_length=1)

    @model_validator(mode="after")
    def _shapes_match(self):
        lengths = {len(self.steps), len(self.base_fee_low_voltage), len(self.base_fee_high_voltage)}
        if len(lengths) != 1:
            raise ValueError("steps 와 두 base_fee 목록의 길이가 같아야 한다")
        if self.steps[-1].limit_kwh is not None:
            raise ValueError("마지막 구간의 limit_kwh 는 비어 있어야 한다(상한 없음)")
        limits = [s.limit_kwh for s in self.steps[:-1]]
        if any(limit is None for limit in limits):
            raise ValueError("마지막이 아닌 구간은 limit_kwh 가 있어야 한다")
        if limits != sorted(limits):
            raise ValueError("limit_kwh 는 오름차순이어야 한다")
        return self

    def base_fee(self, contract: ContractType, total_kwh: float) -> int:
        fees = (
            self.base_fee_low_voltage if contract == "low_voltage" else self.base_fee_high_voltage
        )
        for index, step in enumerate(self.steps):
            if step.limit_kwh is None or total_kwh <= step.limit_kwh:
                return fees[index]
        return fees[-1]

    def scaled(self, days: int, total_days: int) -> "SeasonTariff":
        """누진 구간을 일수 비율로 줄인 요금표(일할 계산용). 구간은 kWh 단위로 반올림한다."""
        steps = [
            step
            if step.limit_kwh is None
            else step.model_copy(
                update={"limit_kwh": float(_round_half_up(step.limit_kwh * days / total_days))}
            )
            for step in self.steps
        ]
        return self.model_copy(update={"steps": steps})

    def energy_fee(self, contract: ContractType, total_kwh: float) -> float:
        remaining = max(0.0, total_kwh)
        previous = 0.0
        total = 0.0
        for step in self.steps:
            if remaining <= 0:
                break
            width = float("inf") if step.limit_kwh is None else step.limit_kwh - previous
            segment = min(remaining, width)
            total += segment * step.rate(contract)
            remaining -= segment
            previous = step.limit_kwh if step.limit_kwh is not None else previous
        return total


def _round_half_up(value: float) -> int:
    return math.floor(value + 0.5)


class KepcoTariff(BaseModel):
    """요금표와 세율. 값의 출처와 확인 시점을 반드시 함께 적는다."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    source: str = Field(min_length=1)
    effective_from: str = Field(min_length=1)
    climate_won_per_kwh: float = Field(ge=0)
    fuel_adj_won_per_kwh: float  # 연료비조정단가는 음수일 수 있다
    vat_rate: float = Field(ge=0, le=1)
    fund_rate: float = Field(ge=0, le=1)
    summer_months: list[int] = Field(min_length=1)
    summer: SeasonTariff
    other: SeasonTariff

    @model_validator(mode="after")
    def _months_valid(self):
        if any(not 1 <= m <= 12 for m in self.summer_months):
            raise ValueError("summer_months 는 1~12 범위여야 한다")
        return self

    def season(self, month: int) -> SeasonTariff:
        return self.summer if month in self.summer_months else self.other

    def bill(self, total_kwh: float, *, month: int, contract: ContractType) -> int:
        """한 달이 한 계절에 모두 들어가는 경우의 청구금액(원)."""
        return self.bill_for_parts(total_kwh, [(month, 1)], contract=contract)

    def bill_for_parts(
        self,
        total_kwh: float,
        parts: list[tuple[int, int]],
        *,
        contract: ContractType,
        discount_won: int = 0,
    ) -> int:
        """청구금액(원). `parts` 는 사용 기간을 달별로 나눈 [(달, 일수)] 다 (D-053)."""
        return self.breakdown(total_kwh, parts, contract=contract, discount_won=discount_won)[
            "bill"
        ]

    def breakdown(
        self,
        total_kwh: float,
        parts: list[tuple[int, int]],
        *,
        contract: ContractType,
        discount_won: int = 0,
    ) -> dict[str, int]:
        """요금 항목별 금액(원). 한전 계산 방식을 따른다 (D-053, D-058).

        항목별 끝수 처리 — 한전 「주택용 사용량별 요금표」와 요금계산기 출력으로 확인:
          기본요금·전력량요금·기후환경요금·연료비조정요금: 각각 원 미만 절사
          전기요금계 = 기본요금 + 전력량요금 + 기후환경요금 + 연료비조정요금 − 복지할인
          부가가치세 = 전기요금계 × 10% (원 미만 4사5입)
          전력산업기반기금 = 전기요금계 × 기금률 (10원 미만 절사)
          청구금액 = 전기요금계 + 부가세 + 기금 (10원 미만 절사)

        사용 기간이 하계(7~8월)와 그 밖의 달에 걸치면 일할 계산한다 — 요금계산기 출력으로 확인:
          사용량을 일수 비율로 나눈다(kWh 단위로 반올림, 나머지는 뒤 계절에).
          각 계절의 누진 구간도 일수 비율로 줄인다(kWh 단위로 반올림).
          기본요금은 '그 달 전체 사용량이 그 계절에서 해당하는 구간'의 기본요금 × 일수 비율이다.

        `discount_won` 은 고지서에 찍힌 복지할인 금액이다.
        전기요금계에서 뺀다(0원 아래로는 내려가지 않는다).
        """
        if total_kwh < 0:
            raise ValueError("total_kwh must be >= 0")
        if discount_won < 0:
            raise ValueError("discount_won must be >= 0")
        total_days = sum(days for _, days in parts)
        if total_days <= 0 or any(days < 0 for _, days in parts):
            raise ValueError("parts must cover at least one day")
        by_season: dict[bool, int] = {}
        for month, days in parts:
            summer = month in self.summer_months
            by_season[summer] = by_season.get(summer, 0) + days
        seasons = [(summer, days) for summer, days in by_season.items() if days > 0]
        base = energy = 0.0
        if len(seasons) == 1:
            season = self.summer if seasons[0][0] else self.other
            base = season.base_fee(contract, total_kwh)
            energy = season.energy_fee(contract, total_kwh)
        else:
            remaining = total_kwh
            for index, (summer, days) in enumerate(seasons):
                season = self.summer if summer else self.other
                last = index == len(seasons) - 1
                usage = remaining if last else float(_round_half_up(total_kwh * days / total_days))
                usage = min(usage, remaining)
                remaining -= usage
                base += int(season.base_fee(contract, total_kwh) * days / total_days)
                energy += season.scaled(days, total_days).energy_fee(contract, usage)
        base = int(base)
        energy = int(energy)
        climate = int(total_kwh * self.climate_won_per_kwh)
        fuel = math.floor(total_kwh * self.fuel_adj_won_per_kwh)  # 음수 단가도 원 미만 절사
        charge = max(0, base + energy + climate + fuel - discount_won)
        vat = int(charge * self.vat_rate + 0.5)  # 원 미만 4사5입
        fund = int(charge * self.fund_rate / 10) * 10  # 10원 미만 절사
        return {
            "base": base,
            "energy": energy,
            "climate": climate,
            "fuel": fuel,
            "discount": min(discount_won, base + energy + climate + fuel),
            "charge": charge,
            "vat": vat,
            "fund": fund,
            "bill": (charge + vat + fund) // 10 * 10,  # 10원 미만 절사
        }

    def marginal_cost(
        self, baseline_kwh: float, extra_kwh: float, *, month: int, contract: ContractType
    ) -> int:
        """`extra_kwh` 를 더 썼을 때 추가로 내는 금액 = 그만큼 아꼈을 때의 절감액.

        누진 구조라 같은 extra_kwh 라도 baseline 위치에 따라 달라진다.
        """
        if extra_kwh < 0:
            raise ValueError("extra_kwh must be >= 0")
        with_extra = self.bill(baseline_kwh + extra_kwh, month=month, contract=contract)
        without = self.bill(baseline_kwh, month=month, contract=contract)
        return max(0, with_extra - without)

    def kwh_for_bill(
        self,
        target_won: int,
        parts: list[tuple[int, int]],
        *,
        contract: ContractType,
        discount_won: int = 0,
        max_kwh: float = 3000.0,
    ) -> float | None:
        """청구금액이 `target_won` 을 넘지 않는 가장 큰 사용량(kWh, 0.1 단위) (D-053).

        청구금액은 사용량에 대해 줄어들지 않으므로 이분 탐색으로 거꾸로 구한다.
        0kWh 의 청구금액(기본요금)보다 적은 금액이면 None 이다.
        """

        def bill(kwh: float) -> int:
            return self.bill_for_parts(kwh, parts, contract=contract, discount_won=discount_won)

        if target_won < bill(0.0):
            return None
        if bill(max_kwh) <= target_won:
            return max_kwh
        low, high = 0, round(max_kwh * 10)  # 0.1kWh 단위의 정수로 탐색한다
        while high - low > 1:
            mid = (low + high) // 2
            if bill(mid / 10) <= target_won:
                low = mid
            else:
                high = mid
        return low / 10

    def step_index(self, total_kwh: float, month: int) -> int:
        """1부터 세는 누진 단계. 화면에서 '지금 ○단계'를 보여 줄 때 쓴다."""
        steps = self.season(month).steps
        for index, step in enumerate(steps, start=1):
            if step.limit_kwh is None or total_kwh <= step.limit_kwh:
                return index
        return len(steps)

    def next_step_kwh(self, total_kwh: float, month: int) -> float | None:
        """다음 누진 구간까지 남은 사용량(kWh). 마지막 구간이면 None."""
        for step in self.season(month).steps:
            if step.limit_kwh is not None and total_kwh <= step.limit_kwh:
                return step.limit_kwh - total_kwh
        return None


def billing_period(meter_day: int | None, today: date) -> tuple[date, date]:
    """오늘이 들어 있는 사용 기간 (시작일, 끝일). 검침일을 모르면 그 달 1일~말일이다 (D-053).

    검침일이 d 이면 사용 기간은 d일부터 다음 달 d-1일까지다.
    그 달에 없는 날(예: 31일)은 말일로 본다.
    """
    if meter_day is None:
        return today.replace(day=1), today.replace(day=monthrange(today.year, today.month)[1])

    def anchor(year: int, month: int) -> date:
        return date(year, month, min(meter_day, monthrange(year, month)[1]))

    start = anchor(today.year, today.month)
    if today < start:
        previous = today.replace(day=1) - timedelta(days=1)
        start = anchor(previous.year, previous.month)
    following = (start.replace(day=1) + timedelta(days=32)).replace(day=1)
    return start, anchor(following.year, following.month) - timedelta(days=1)


def month_parts(start: date, end: date) -> list[tuple[int, int]]:
    """사용 기간을 달별 일수로 나눈다. [(달, 일수)]"""
    if end < start:
        raise ValueError("end must not be before start")
    parts: dict[int, int] = {}
    day = start
    while day <= end:
        parts[day.month] = parts.get(day.month, 0) + 1
        day += timedelta(days=1)
    return list(parts.items())
