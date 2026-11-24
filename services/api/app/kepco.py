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
        """청구금액(원). 명세 2.1절의 반올림·절사 규칙을 그대로 따른다."""
        if total_kwh < 0:
            raise ValueError("total_kwh must be >= 0")
        season = self.season(month)
        charge = (
            season.base_fee(contract, total_kwh)
            + season.energy_fee(contract, total_kwh)
            + total_kwh * self.climate_won_per_kwh
            + total_kwh * self.fuel_adj_won_per_kwh
        )
        vat = int(
            charge * self.vat_rate + 0.5
        )  # 부가세: 원 미만 4사5입 (round()는 0.5에서 짝수로 간다)
        fund = int(charge * self.fund_rate / 10) * 10  # 기금: 10원 미만 절사
        return int((charge + vat + fund) / 10) * 10  # 청구금액: 10원 미만 절사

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
