// 우리 집 실내 상태(더워요·쾌적해요 등)와 실내외 온도 차이. 새 기준 숫자를 만들지 않는다:
// 상태는 서버 권고(행동 코드·사유 코드)에서, 차이는 두 온도의 부호와 뺄셈에서만 나온다.
import type { HomeResponse } from '../contracts';
import { heatAlert } from './heat';

export type IndoorKind = 'hot' | 'cool' | 'comfy' | 'neutral';
export type IndoorState = { kind: IndoorKind; label: string };

export function indoorState(home: HomeResponse): IndoorState {
  const r = home.recommendation;
  if (heatAlert(home) || r.reason_codes.includes('COMFORT_HOT') || r.action_code === 'BLOCK_HEAT' || r.action_code === 'USE_COOLING' || r.action_code === 'HEAT_WARNING') return { kind: 'hot', label: '더워요' };
  if (r.reason_codes.includes('COMFORT_COLD')) return { kind: 'cool', label: '쌀쌀해요' };
  if (r.action_code === 'KEEP_SETTING') return { kind: 'comfy', label: '쾌적해요' };
  return { kind: 'neutral', label: '보통이에요' };
}
