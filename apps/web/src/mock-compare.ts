// D-076: /demo/compare 모의 응답. 서버의 build_demo_compare(실제 예측식·기준·엔진) 결과를 그대로 옮겼다.
// 손으로 고치지 말고, 기준이 바뀌면 서버 결과로 다시 만든다(docs/DECISIONS.md D-076).
import type { DemoCompareOut } from './contracts';

export const DEMO_COMPARE_MOCK: Record<string, DemoCompareOut> = {
  "14": {
    "mode": "demo",
    "sample": true,
    "region_label": "경기도 수원시",
    "date_label": "2026년 8월 8일 기상 기록 (시연 예시)",
    "hour_kst": 14,
    "weather_app_temp_c": 33.1,
    "cloud_tenths": 5.0,
    "available_hours": [
      14,
      17,
      21
    ],
    "rule_version": "rules-v1.8-heat-2026-11-29",
    "zero_hardware_note": "실내 센서나 스마트 가전 없이, 최근 72시간의 바깥 기온·구름양과 집 정보(준공연대·층 위치·창문 방향)를 EnergyPlus 건물 시뮬레이션으로 만든 예측식에 넣어 집 안 더위를 추정합니다.",
    "safety_principle_note": "추정값은 창문 환기와 열기 차단에만 씁니다. 추정에는 오차와 여유를 빼서, 틀리더라도 '권하지 않는 쪽'으로 판단합니다. 냉방과 위험 판단은 직접 잰 집 안 온도와 체감 응답으로만 합니다.",
    "assumption_note": "기온과 구름양은 2026년 8월 8일 수원 기록입니다. 습도·비·바람·대기질은 기록에 없어 시연용 가정값(습도 65%, 비 없음, 미세먼지 좋음)을 씁니다. 판단은 실제 서비스와 같은 기준과 엔진으로 냈습니다.",
    "houses": [
      {
        "key": "A",
        "name": "A집",
        "profile_label": "노후(1990년 이하 준공) · 최상층 · 남향",
        "era": "A",
        "floor_position": "top",
        "window_direction": "S",
        "thermal_level": "high",
        "action_code": "CHECK_COMFORT",
        "action_label": "체감 확인",
        "headline": "덥거나 추운지 알려 주세요",
        "reason_summary": "최근 실내 정보가 없습니다. 바깥 정보는 참고만 하고 실내 온도나 체감을 확인해 주세요.",
        "temperature_basis": "추정 36.1℃에서 오차 1.4℃와 여유 3℃를 두면 31.7~40.5℃예요. 바깥(33.1℃)이 이 범위 안에 있어, 창문을 열지 닫을지 추정만으로 정하지 않고 체감을 물어요.",
        "measure_suggested": true,
        "relative_cooler_than_a_c": null
      },
      {
        "key": "B",
        "name": "B집",
        "profile_label": "신축(2018년 이후 준공) · 중간층 · 북향",
        "era": "E",
        "floor_position": "middle",
        "window_direction": "N",
        "thermal_level": "high",
        "action_code": "CHECK_COMFORT",
        "action_label": "체감 확인",
        "headline": "덥거나 추운지 알려 주세요",
        "reason_summary": "최근 실내 정보가 없습니다. 바깥 정보는 참고만 하고 실내 온도나 체감을 확인해 주세요.",
        "temperature_basis": "추정 33.2℃에서 오차 1.3℃와 여유 3℃를 두면 28.9~37.5℃예요. 바깥(33.1℃)이 이 범위 안에 있어, 창문을 열지 닫을지 추정만으로 정하지 않고 체감을 물어요.",
        "measure_suggested": true,
        "relative_cooler_than_a_c": 2.9
      }
    ]
  },
  "17": {
    "mode": "demo",
    "sample": true,
    "region_label": "경기도 수원시",
    "date_label": "2026년 8월 8일 기상 기록 (시연 예시)",
    "hour_kst": 17,
    "weather_app_temp_c": 28.9,
    "cloud_tenths": 1.0,
    "available_hours": [
      14,
      17,
      21
    ],
    "rule_version": "rules-v1.8-heat-2026-11-29",
    "zero_hardware_note": "실내 센서나 스마트 가전 없이, 최근 72시간의 바깥 기온·구름양과 집 정보(준공연대·층 위치·창문 방향)를 EnergyPlus 건물 시뮬레이션으로 만든 예측식에 넣어 집 안 더위를 추정합니다.",
    "safety_principle_note": "추정값은 창문 환기와 열기 차단에만 씁니다. 추정에는 오차와 여유를 빼서, 틀리더라도 '권하지 않는 쪽'으로 판단합니다. 냉방과 위험 판단은 직접 잰 집 안 온도와 체감 응답으로만 합니다.",
    "assumption_note": "기온과 구름양은 2026년 8월 8일 수원 기록입니다. 습도·비·바람·대기질은 기록에 없어 시연용 가정값(습도 65%, 비 없음, 미세먼지 좋음)을 씁니다. 판단은 실제 서비스와 같은 기준과 엔진으로 냈습니다.",
    "houses": [
      {
        "key": "A",
        "name": "A집",
        "profile_label": "노후(1990년 이하 준공) · 최상층 · 남향",
        "era": "A",
        "floor_position": "top",
        "window_direction": "S",
        "thermal_level": "high",
        "action_code": "VENTILATE",
        "action_label": "창문 환기",
        "headline": "창문을 열어 환기해 보세요",
        "reason_summary": "지금은 바깥이 집 안보다 시원할 것으로 보여요. 비·먼지·바람 조건도 괜찮아요. 창문을 열어 요금 걱정 없이 열기를 식혀 보세요. 다만 바깥 공기가 조금 습해서 꿉꿉할 수 있어요. 집 안 온도는 재지 않고 추정한 값이라, 온도를 입력하면 더 정확하게 안내해요.",
        "temperature_basis": "추정 35.2℃에서 오차 1.4℃와 여유 3℃를 두면 30.8~39.6℃예요. 낮게 잡아도 바깥(28.9℃)보다 1.5℃ 넘게 더워 창문 환기가 도움이 돼요.",
        "measure_suggested": true,
        "relative_cooler_than_a_c": null
      },
      {
        "key": "B",
        "name": "B집",
        "profile_label": "신축(2018년 이후 준공) · 중간층 · 북향",
        "era": "E",
        "floor_position": "middle",
        "window_direction": "N",
        "thermal_level": "high",
        "action_code": "CHECK_COMFORT",
        "action_label": "체감 확인",
        "headline": "덥거나 추운지 알려 주세요",
        "reason_summary": "최근 실내 정보가 없습니다. 바깥 정보는 참고만 하고 실내 온도나 체감을 확인해 주세요.",
        "temperature_basis": "추정 32.8℃에서 오차 1.3℃와 여유 3℃를 두면 28.5~37.1℃예요. 바깥(28.9℃)이 이 범위 안에 있어, 창문을 열지 닫을지 추정만으로 정하지 않고 체감을 물어요.",
        "measure_suggested": true,
        "relative_cooler_than_a_c": 2.4
      }
    ]
  },
  "21": {
    "mode": "demo",
    "sample": true,
    "region_label": "경기도 수원시",
    "date_label": "2026년 8월 8일 기상 기록 (시연 예시)",
    "hour_kst": 21,
    "weather_app_temp_c": 26.7,
    "cloud_tenths": 10.0,
    "available_hours": [
      14,
      17,
      21
    ],
    "rule_version": "rules-v1.8-heat-2026-11-29",
    "zero_hardware_note": "실내 센서나 스마트 가전 없이, 최근 72시간의 바깥 기온·구름양과 집 정보(준공연대·층 위치·창문 방향)를 EnergyPlus 건물 시뮬레이션으로 만든 예측식에 넣어 집 안 더위를 추정합니다.",
    "safety_principle_note": "추정값은 창문 환기와 열기 차단에만 씁니다. 추정에는 오차와 여유를 빼서, 틀리더라도 '권하지 않는 쪽'으로 판단합니다. 냉방과 위험 판단은 직접 잰 집 안 온도와 체감 응답으로만 합니다.",
    "assumption_note": "기온과 구름양은 2026년 8월 8일 수원 기록입니다. 습도·비·바람·대기질은 기록에 없어 시연용 가정값(습도 65%, 비 없음, 미세먼지 좋음)을 씁니다. 판단은 실제 서비스와 같은 기준과 엔진으로 냈습니다.",
    "houses": [
      {
        "key": "A",
        "name": "A집",
        "profile_label": "노후(1990년 이하 준공) · 최상층 · 남향",
        "era": "A",
        "floor_position": "top",
        "window_direction": "S",
        "thermal_level": "high",
        "action_code": "VENTILATE",
        "action_label": "창문 환기",
        "headline": "창문을 열어 환기해 보세요",
        "reason_summary": "지금은 바깥이 집 안보다 시원할 것으로 보여요. 비·먼지·바람 조건도 괜찮아요. 창문을 열어 요금 걱정 없이 열기를 식혀 보세요. 집 안 온도는 재지 않고 추정한 값이라, 온도를 입력하면 더 정확하게 안내해요.",
        "temperature_basis": "추정 33.9℃에서 오차 1.4℃와 여유 3℃를 두면 29.5~38.3℃예요. 낮게 잡아도 바깥(26.7℃)보다 1.5℃ 넘게 더워 창문 환기가 도움이 돼요.",
        "measure_suggested": true,
        "relative_cooler_than_a_c": null
      },
      {
        "key": "B",
        "name": "B집",
        "profile_label": "신축(2018년 이후 준공) · 중간층 · 북향",
        "era": "E",
        "floor_position": "middle",
        "window_direction": "N",
        "thermal_level": "high",
        "action_code": "CHECK_COMFORT",
        "action_label": "체감 확인",
        "headline": "덥거나 추운지 알려 주세요",
        "reason_summary": "최근 실내 정보가 없습니다. 바깥 정보는 참고만 하고 실내 온도나 체감을 확인해 주세요.",
        "temperature_basis": "추정 32.2℃에서 오차 1.3℃와 여유 3℃를 두면 27.9~36.5℃예요. 낮게 잡은 27.9℃가 바깥(26.7℃)보다 1.5℃ 넘게 덥지는 않아, 틀리더라도 권하지 않는 쪽으로 환기를 권하지 않고 체감을 물어요.",
        "measure_suggested": true,
        "relative_cooler_than_a_c": 1.7
      }
    ]
  }
};
