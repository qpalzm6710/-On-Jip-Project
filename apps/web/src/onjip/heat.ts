// 위험 단계(폭염 주의) 여부와 냉방 권고 여부. 기준 숫자는 서버(config/rules_v1.yaml)가 정하므로, 화면은 서버가 낸 권고·사유 코드만 읽는다.
import type { HomeResponse } from '../contracts';

/**
 * 위험 단계 안내를 띄울지. 서버가 폭염 안전 가드레일(HEAT_RISK_GUARDRAIL, [4단계])을 사유로 냈거나 시연 폭염 상황일 때만 참이다.
 * 서버가 경기 기후보험 안내(safety_benefit)와 안전 알림을 붙이는 조건과 같다(D-037, config/notify_v1.yaml).
 * - 냉방기가 '있어요'가 아닌 집은 이 단계에서 USE_COOLING이 아니라 HEAT_WARNING을 받는다(D-046). 행동 코드로 가리면 이 집들이 빠진다.
 * - [3단계] 냉방 권고(COOLING_REQUIRED)는 위험 단계가 아니다. 냉방 권고 여부는 coolingAdvised로 따로 본다.
 * 쉼터 안내는 하지 않는다(D-046). 옛 GO_SHELTER 기록만 같은 단계로 본다.
 */
export function heatAlert(home: HomeResponse): boolean {
  const r = home.recommendation;
  return r.action_code === 'GO_SHELTER' || r.reason_codes.includes('HEAT_RISK_GUARDRAIL') || r.reason_codes.includes('DEMO_HEAT_ALERT');
}

/** 서버가 지금 냉방을 권하는지. 냉방기가 '있어요'가 아닌 집에는 서버가 권하지 않으므로(D-046) 화면도 에어컨 문구를 내지 않는다. */
export function coolingAdvised(home: HomeResponse): boolean {
  const r = home.recommendation;
  return r.action_code === 'USE_COOLING' || r.secondary_action === 'USE_COOLING';
}
