// 폭염 주의 여부와 시간 표시. 기준 숫자는 서버(config/rules_v0.yaml)가 정하므로, 화면은 서버가 낸 권고 코드만 읽는다.
import type { HomeResponse } from '../contracts';

/** 서버 권고가 냉방 가동(폭염 4단계 중 3·4단계)이거나 시연 폭염 상황이면 주의로 본다. 쉼터 안내는 하지 않는다(D-046, 옛 GO_SHELTER 기록만 같은 단계로 본다). */
export function heatAlert(home: HomeResponse): boolean {
  const r = home.recommendation;
  return r.action_code === 'GO_SHELTER' || r.action_code === 'USE_COOLING' || r.reason_codes.includes('DEMO_HEAT_ALERT');
}
