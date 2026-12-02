// 날씨에 맞춰 새 디자인(스마트홈 스킨)의 분위기를 바꾼다. 읽는 값은 서버가 준 현재 날씨(강수 형태 pty, 예보의 하늘 상태 sky), 서버의 폭염 판단(heatAlert), 지금 시각뿐이다. 새 기준 숫자를 만들지 않는다.
//  비/눈: 강수 형태 코드(기상청 PTY: 1 비, 2 비와 눈, 3 눈, 4 소나기, 5 빗방울, 6 빗방울과 눈날림, 7 눈날림). 3·7은 눈, 나머지는 비.
//  값이 없거나 맞는 날씨가 없으면 'clear'(기본 디자인 그대로).
import { useSyncExternalStore } from 'react';
import type { HomeResponse } from '../contracts';
import { usable } from '../home-model';
import { heatAlert } from './heat';
import { usableHours } from './predict';

export type Skin = 'rain' | 'snow' | 'heat' | 'night' | 'cloud' | 'clear';

export function skinOf(home: HomeResponse, now: Date = new Date()): Skin {
  const pty = home.outdoor.values.pty;
  if (usable(pty) && pty.value > 0) return pty.value === 3 || pty.value === 7 ? 'snow' : 'rain';
  if (heatAlert(home)) return 'heat';
  const h = now.getHours();
  if (h >= 20 || h < 6) return 'night';
  const sky = usableHours(home)[0]?.sky;
  if (typeof sky === 'number' && sky >= 4) return 'cloud'; // 흐림
  return 'clear';
}

let current: Skin = 'clear';
const listeners = new Set<() => void>();
/** 지금 날씨 분위기를 기억하고 <html data-weather>에 반영한다. 홈 응답을 받을 때마다 갱신되며 다른 화면에서도 그대로 이어진다. */
export function setWeatherSkin(s: Skin) {
  if (s === current) return;
  current = s;
  if (typeof document !== 'undefined') document.documentElement.dataset.weather = s;
  listeners.forEach(l => l());
}
export const getWeatherSkin = () => current;
export function useWeatherSkin(): Skin {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getWeatherSkin, () => 'clear' as Skin);
}
