// 온이(집 캐릭터)의 표정을 정하는 규칙. 새 기준 숫자를 만들지 않고, 서버가 낸 권고 코드와 지금 시각만 읽는다.
import type { HomeResponse } from '../contracts';
import { heatAlert } from './heat';

export type Mood = 'cool' | 'warm' | 'warning' | 'breeze' | 'night' | 'wait';

export function moodOf(home: HomeResponse, now: Date = new Date()): Mood {
  const r = home.recommendation;
  if (heatAlert(home)) return 'warning';
  if (r.action_code === 'VENTILATE') return 'breeze';
  if (r.action_code === 'HOLD_DATA_MISSING') return 'wait';
  if (r.reason_codes.includes('COMFORT_HOT') || r.action_code === 'BLOCK_HEAT') return 'warm';
  const h = now.getHours();
  if (h >= 22 || h < 6) return 'night';
  return 'cool';
}
