"""Typed view of config/rules_v0.yaml. Field names below are contract.

v1.0 (DECISIONS D-024): the four-stage summer heat decision rules confirmed on 2026-10-29
replace the development-only placeholders. Thresholds live in the YAML only (AGENTS.md 6).
"""

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StaleAfterMin(BaseModel):
    kma: int = Field(gt=0)
    # 초단기예보: 발표 시각 기준 (D-032). 이보다 오래된 예보는 쓰지 않는다.
    kma_forecast: int = Field(gt=0)
    airkorea: int = Field(gt=0)
    indoor_manual: int = Field(gt=0)


class AdaptiveVentilation(BaseModel):
    """D-048: 환기를 권하는 실내 온도를 계절에 맞춘다 (ASHRAE 55 적응형 쾌적 모델).

    최근 days 일의 일평균기온 평균(prevailing mean, Tpm)으로 쾌적 온도 = slope × Tpm + intercept_c,
    그 위아래 half_width_c 까지를 쾌적 범위로 본다.
    환기 시작 온도 = min(범위 상한, ventilate_indoor_min_c).
    Tpm 이 [mean_min_c, mean_max_c] 밖이거나 자료가 부족하면 쓰지 않고 고정 기준을 쓴다.
    """

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    enabled: bool = False
    slope: float = Field(gt=0, lt=1)
    intercept_c: float
    half_width_c: float = Field(gt=0, le=10)
    mean_min_c: float
    mean_max_c: float
    days: int = Field(ge=1, le=31)
    min_valid_days: int = Field(ge=1, le=31)
    max_age_days: int = Field(ge=1, le=10)  # 마지막 일자료가 이보다 오래되면 쓰지 않는다
    stations: dict[str, int] = Field(default_factory=dict)  # 시군구 이름 앞부분 → ASOS 지점번호


class DayPeriods(BaseModel):
    """D-091: 오전·오후·저녁이 시작하는 시(한국 시간). 저녁은 자정에 끝난다. 표시용 구분이다."""

    model_config = ConfigDict(extra="forbid")

    morning_from_hour: int = Field(ge=0, le=23)
    afternoon_from_hour: int = Field(ge=0, le=23)
    evening_from_hour: int = Field(ge=0, le=23)

    @model_validator(mode="after")
    def _ordered(self):
        if not self.morning_from_hour < self.afternoon_from_hour < self.evening_from_hour:
            raise ValueError("day_periods must be ordered: morning < afternoon < evening")
        return self

    def spans(self) -> tuple[tuple[str, int, int], ...]:
        """(이름, 시작 시, 끝 시(포함하지 않음))."""
        return (
            ("morning", self.morning_from_hour, self.afternoon_from_hour),
            ("afternoon", self.afternoon_from_hour, self.evening_from_hour),
            ("evening", self.evening_from_hour, 24),
        )


class IndoorEstimateRules(BaseModel):
    """D-051: 추정 실내온도(EnergyPlus 예측식)를 환기·열기 차단 판단에 쓰는 기준."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    enabled: bool = False
    # 추정이 가정하는 생활 조건. 모델 문서가 실측 세대와 가장 가깝다고 본 조건이다.
    scenario: str = "NOAC_NIGHTVENT"
    # 예측식 오차(±1.96×RMSE)에 더하는 여유(℃). 실제 집과의 오차를 모르기 때문에 둔다(가정값).
    extra_margin_c: float = Field(ge=0)
    # 외기 이력의 빈 시간을 이웃 값으로 메울 수 있는 최대 길이(시간). 넘으면 계산하지 않는다.
    max_gap_h: int = Field(ge=0)
    # 예측식은 수원 기상으로 만들었다. 이 시군구로 시작하는 동네에만 쓴다(D-083: 경기도 전체).
    sigungu_prefixes: list[str] = Field(min_length=1)
    # 오전·오후·저녁의 경계(D-091). 기본값을 두지 않는다: 숫자는 config/rules_v0.yaml 에만 있다.
    day_periods: DayPeriods


class VentilateChoice(BaseModel):
    """D-052: 가구가 직접 고르는 환기 시작 온도의 범위와, 체감 응답으로 조정을 제안하는 기준."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    min_c: float
    max_c: float
    step_c: float = Field(gt=0)
    # 제안: 최근 window_days 일 동안, 지금 시작 온도의 위·아래 band_c 안에서 남긴 체감을 본다.
    suggest_window_days: int = Field(gt=0)
    suggest_band_c: float = Field(gt=0)
    suggest_min_answers: int = Field(gt=0)  # 이만큼 답이 모여야 제안한다
    # D-064: 그 답이 서로 다른 날 이만큼에 걸쳐 있어야 한다(하루에 몰린 응답으로는 제안하지 않는다).
    suggest_min_days: int = Field(default=1, gt=0)
    suggest_share: float = Field(gt=0.5, le=1)  # 그중 이 비율 이상이 같은 방향일 때
    # 제안을 넘기거나 수락한 뒤 다시 제안하지 않는 기간(일)
    suggest_cooldown_days: int = Field(ge=0)

    def model_post_init(self, _context: object) -> None:
        if not self.min_c <= self.max_c:
            raise ValueError("ventilate_choice: min_c <= max_c 여야 한다")

    def allowed(self, value: float) -> bool:
        steps = (value - self.min_c) / self.step_c
        return self.min_c <= value <= self.max_c and abs(steps - round(steps)) < 1e-6


class RulesConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    rule_version: str = Field(min_length=1)
    # [1단계] 창문 환기 골든타임
    ventilate_indoor_min_c: float
    ventilate_temp_margin_c: float = Field(gt=0)
    ventilate_humidity_max_pct: float = Field(gt=0, le=100)
    # 실내 습도를 아는 가구: 외기 이슬점이 실내 이슬점보다 이 값(℃) 이상 낮아야 환기 (D-029)
    ventilate_dewpoint_margin_c: float = Field(ge=0)
    # D-036: true면 실내 습도를 모르는 가구에는 환기를 권하지 않고 판단을 보류한다
    # (외기 습도 상한만으로 대신 판단하지 않는다). false면 D-029의 종전 기준을 쓴다.
    ventilate_requires_indoor_humidity: bool = False
    # D-058: 집 안 습도를 모른 채 판단할 때(추정 실내온도, 저녁 예고) 쓰는 바깥 이슬점 상한(℃).
    # 없으면 종전대로 외기 상대습도 상한(ventilate_humidity_max_pct)을 쓴다.
    ventilate_outdoor_dewpoint_max_c: float | None = None
    # D-065: 그 아래의 '환기 좋음' 기준(℃).
    # 이 값과 상한 사이면 환기는 권하되 꿉꿉할 수 있다고 알린다.
    # 오늘 '끈적해요'를 남긴 가구에는 상한 대신 이 값을 쓴다. 없으면 단계를 나누지 않는다.
    ventilate_outdoor_dewpoint_comfort_c: float | None = None
    # [2단계] 열기 유입 사전 차단
    heat_ingress_margin_c: float = Field(gt=0)
    # [3단계] 필수 냉방 가동 (주의 임계선)
    cooling_required_indoor_c: float
    # [4단계] 폭염 안전 가드레일 (위험 임계선)
    heat_guardrail_indoor_c: float
    # 확정본이 함께 제시한 체감온도 참고값. 실내 습도 미측정이라 판단에 쓰지 않는다.
    heat_guardrail_apparent_c: float
    wind_limit_ms: float = Field(gt=0)
    air_grade_block_at: int = Field(gt=0)
    stale_after_min: StaleAfterMin
    recommendation_valid_min: int = Field(gt=0)
    # Secondary rule: follow the resident's 더워요/추워요 answer when no stage matched.
    comfort_based_hvac: bool = False
    comfort_recent_min: int = Field(default=180, gt=0)
    # 동절기 난방은 확장 기능(Could / Phase 2). 하절기 MVP에서는 온도 기반 난방 판단을 하지 않는다.
    heating_is_phase2: bool = True
    # D-048: 계절별 환기 시작 온도. 없으면 고정 기준(ventilate_indoor_min_c)만 쓴다.
    adaptive_ventilation: AdaptiveVentilation | None = None
    # D-051: 추정 실내온도로 환기·열기 차단을 판단한다. 없으면 직접 입력한 온도로만 판단한다.
    indoor_estimate: IndoorEstimateRules | None = None
    # D-052: 가구가 환기 시작 온도를 직접 고를 수 있는 범위. 없으면 고를 수 없다.
    ventilate_choice: VentilateChoice | None = None

    def model_post_init(self, _context: object) -> None:
        if not (
            self.ventilate_indoor_min_c
            <= self.cooling_required_indoor_c
            <= self.heat_guardrail_indoor_c
        ):
            raise ValueError(
                "4단계 임계값은 ventilate_indoor_min_c <= cooling_required_indoor_c "
                "<= heat_guardrail_indoor_c 순서여야 한다"
            )
        cap, comfort = (
            self.ventilate_outdoor_dewpoint_max_c,
            self.ventilate_outdoor_dewpoint_comfort_c,
        )
        if comfort is not None and (cap is None or comfort > cap):
            raise ValueError(
                "ventilate_outdoor_dewpoint_comfort_c 는 "
                "ventilate_outdoor_dewpoint_max_c 이하여야 한다"
            )
        choice = self.ventilate_choice
        if choice is not None and not (
            choice.min_c <= self.ventilate_indoor_min_c <= choice.max_c
            and choice.max_c <= self.cooling_required_indoor_c
        ):
            raise ValueError(
                "ventilate_choice 범위는 추천값(ventilate_indoor_min_c)을 포함하고 "
                "냉방 기준(cooling_required_indoor_c)을 넘지 않아야 한다"
            )
