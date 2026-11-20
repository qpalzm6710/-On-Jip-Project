// 온이(집 캐릭터)의 표정을 정하는 규칙. 새 기준 숫자를 만들지 않고, 서버가 낸 권고 코드와 지금 시각만 읽는다.
import type { HomeResponse } from '../contracts';
import { usable } from '../home-model';
import { heatAlert } from './heat';
import type { WeatherKind } from './WeatherIcon';

export type Mood = 'cool' | 'warm' | 'warning' | 'breeze' | 'night' | 'wait';

export function moodOf(home: HomeResponse, now: Date = new Date()): Mood {
  const r = home.recommendation;
  if (heatAlert(home)) return 'warning';
  if (r.action_code === 'VENTILATE') return 'breeze';
  if (r.action_code === 'HOLD_DATA_MISSING') return 'wait';
  if (r.reason_codes.includes('COMFORT_HOT') || r.action_code === 'BLOCK_HEAT' || r.action_code === 'USE_COOLING' || r.action_code === 'HEAT_WARNING') return 'warm'; // 냉방 권고·더위 주의는 위험 단계가 아니어도 더운 상태다
  const h = now.getHours();
  if (h >= 22 || h < 6) return 'night';
  return 'cool';
}

const KIND: Record<Mood, WeatherKind> = { cool: 'cloud', warm: 'part', warning: 'sun', breeze: 'wind', night: 'moon', wait: 'cloud' };
/** 홈에 보여 줄 날씨 아이콘. 비가 오고 있으면 비, 아니면 서버 권고와 시각으로 정한 상태(moodOf)를 따른다. 새 기준 숫자는 만들지 않는다. */
export function weatherKindOf(home: HomeResponse, now: Date = new Date()): WeatherKind {
  const pty = home.outdoor.values.pty;
  if (usable(pty) && pty.value > 0) return 'rain';
  return KIND[moodOf(home, now)];
}
