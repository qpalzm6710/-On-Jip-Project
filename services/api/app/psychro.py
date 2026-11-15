"""습공기 계산. 지금은 이슬점만 둔다 (DECISIONS D-029).

상대습도는 온도의 함수라 실내와 실외를 직접 비교할 수 없다. 같은 수증기량이라도 식으면
상대습도가 올라간다. 실내·실외 공기의 수증기량을 비교하려면 이슬점으로 바꿔 비교한다.

이 모듈의 상수는 판단 기준값이 아니라 Magnus 근사식의 물리 계수다 (AGENTS.md 6의 대상이 아니다).
"""

import math

# Magnus 근사식 계수 (수면 위, 대략 0~60℃ 범위에서 ±0.4℃ 이내)
_MAGNUS_A = 17.27
_MAGNUS_B = 237.7


def dew_point_c(temp_c: float, rh_pct: float) -> float:
    """기온(℃)과 상대습도(%)로 이슬점(℃)을 구한다.

    상대습도는 0 초과 100 이하여야 한다. 0 이하는 물리적으로 관측될 수 없는 값이므로
    계산하지 않고 ValueError를 낸다 (결측을 임의 값으로 바꾸지 않는다, AGENTS.md 3).
    """
    if not 0 < rh_pct <= 100:
        raise ValueError("relative humidity must be in (0, 100]")
    alpha = math.log(rh_pct / 100.0) + _MAGNUS_A * temp_c / (_MAGNUS_B + temp_c)
    return (_MAGNUS_B * alpha) / (_MAGNUS_A - alpha)
