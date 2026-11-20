// 서버 권고가 말하는 우리 집 실내 상태(더움·쌀쌀함). 새 기준 숫자를 만들지 않는다: 상태는 서버 권고(행동 코드·사유 코드)에서만 나온다.
// KEEP_SETTING("지금은 특별히 바꿀 것이 없어요")은 권할 조건이 확인되지 않았다는 뜻이지 집 안이 쾌적하다는 판정이 아니다(rules/engine.py: NO_CONDITION_MATCHED).
// 그래서 '쾌적'으로 옮기지 않고, 신호 없음(neutral)으로 둔다.
import type { HomeResponse } from '../contracts';
import { heatAlert } from './heat';

export type IndoorKind = 'hot' | 'cool' | 'neutral';
export type IndoorState = { kind: IndoorKind; label: string };

export function indoorState(home: HomeResponse): IndoorState {
  const r = home.recommendation;
  if (heatAlert(home) || r.reason_codes.includes('COMFORT_HOT') || r.action_code === 'BLOCK_HEAT' || r.action_code === 'USE_COOLING' || r.action_code === 'HEAT_WARNING') return { kind: 'hot', label: '더워요' };
  if (r.reason_codes.includes('COMFORT_COLD')) return { kind: 'cool', label: '쌀쌀해요' };
  return { kind: 'neutral', label: '판단할 신호가 없어요' };
}
