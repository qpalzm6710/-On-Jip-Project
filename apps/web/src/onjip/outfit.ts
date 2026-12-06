// 오늘 옷차림 안내(참고용). 기상청 예보(기온·바람·강수)로 오늘 어떤 옷이 좋을지 한 줄로 알려 준다.
//
// 근거를 둘로 나눈다.
//  1) 기상청 공식 기준: 바람 세기 용어(4m/s 미만 약한 바람, 4~9 약간 강한, 9~14 강한 바람), 겨울철 체감온도 계산식
//     (기온 10°C 이하·풍속 1.3m/s 이상일 때, 기상자료개방포털), 강수 유무(예보의 강수 형태 코드).
//  2) 시온이 정한 가정값: '몇 도에 어떤 옷' 기준. 기상청에는 기온별 옷차림 공식 기준이 없다(생활기상지수에도 옷차림 없음).
//     그래서 OUTFIT_ASSUMED 값은 팀이 근거를 확인해 확정하기 전까지 임시이고, 화면에 '참고용'으로 밝힌다.
// 값이 없으면 지어내지 않고 null 을 돌려준다(예보도 현재 기온도 없을 때).
import type { ForecastHourOut, HomeResponse } from '../contracts';
import { outdoorTemp, usable } from '../home-model';
import { usableHours } from './predict';

/** 가정값(공식 기준 없음). 체감 기온(°C)이 이 값보다 낮으면 해당 단계의 옷을 권한다. 팀 확정 전 임시값. */
export const OUTFIT_ASSUMED = { heavy: 5, coat: 12, jacket: 18, light: 22, hot: 28, veryHot: 33 } as const;
/** 기상청 예보용어의 바람 세기(m/s). */
export const WIND_KMA = { slightlyStrong: 4, strong: 9 } as const;

export type OutfitLevel = 'heavy' | 'coat' | 'jacket' | 'light' | 'none' | 'hot' | 'veryHot';
export type OutfitAdvice = {
  level: OutfitLevel;
  rain: boolean; snow: boolean;
  humid: boolean; // 낮(11~16시) 예보의 절반 이상이 습도 70% 이상. 70%는 환기 기준(rules_v0.yaml ventilate_humidity_max_pct)과 같은 값이다
  sunny: boolean; // 낮(11~16시) 예보의 절반 이상이 맑음(하늘 상태 1). 자외선 지수는 연결돼 있지 않아 '강하다'고는 하지 않는다
  wind: 'weak' | 'slightly' | 'strong' | null;
  lowFeel: number; lowTemp: number; lowAt: string | null; high: number | null; highAt: string | null; windChill: boolean;
  windMs: number | null;
  lowLevel: OutfitLevel; highLevel: OutfitLevel | null;
  hourly: { at: string; temp: number; level: OutfitLevel }[];
};

const HUMID_PCT = 70; // rules_v0.yaml 의 ventilate_humidity_max_pct(확정본의 외기 습도 상한)와 같은 값
const SKY_CLEAR = 1; // 기상청 하늘 상태 코드: 1 맑음
const kstHourOf = (iso: string) => (new Date(iso).getUTCHours() + 9) % 24;
const RAIN_PTY = new Set([1, 2, 4, 5, 6]);
const SNOW_PTY = new Set([2, 3, 6, 7]);

/** 겨울철 체감온도(기상청): 기온 10°C 이하이고 풍속 1.3m/s 이상일 때만 계산한다. V 는 km/h. 아니면 기온 그대로. */
export function feelTemp(tempC: number, windMs: number | null): { value: number; chill: boolean } {
  if (windMs === null || tempC > 10 || windMs < 1.3) return { value: tempC, chill: false };
  const v = Math.pow(windMs * 3.6, 0.16);
  return { value: 13.12 + 0.6215 * tempC - 11.37 * v + 0.3965 * v * tempC, chill: true };
}

export function windLevel(windMs: number | null): OutfitAdvice['wind'] {
  if (windMs === null) return null;
  return windMs >= WIND_KMA.strong ? 'strong' : windMs >= WIND_KMA.slightlyStrong ? 'slightly' : 'weak';
}

export function levelOf(lowFeel: number, high: number | null): OutfitLevel {
  const a = OUTFIT_ASSUMED;
  if (lowFeel < a.heavy) return 'heavy';
  if (lowFeel < a.coat) return 'coat';
  if (lowFeel < a.jacket) return 'jacket';
  if (lowFeel < a.light) return 'light';
  if (high !== null && high >= a.veryHot) return 'veryHot';
  if (high !== null && high >= a.hot) return 'hot';
  return 'none';
}

/** 현재 기온과 남은 예보 시간대를 함께 보고 오늘 옷차림을 정한다. 기온 값이 하나도 없으면 null. */
export function outfitAdvice(home: HomeResponse): OutfitAdvice | null {
  const now = outdoorTemp(home);
  const hours: ForecastHourOut[] = usableHours(home);
  const windNow = usable(home.outdoor.values.wind_ms) ? (home.outdoor.values.wind_ms.value as number) : null;
  const ptyNow = usable(home.outdoor.values.pty) ? (home.outdoor.values.pty.value as number) : null;
  if (now === null && hours.length === 0) return null;
  const points: { temp: number; wind: number | null; at: string | null }[] = [];
  if (now !== null) points.push({ temp: now, wind: windNow, at: null });
  for (const h of hours) points.push({ temp: h.temp_c as number, wind: typeof h.wind_ms === 'number' ? h.wind_ms : windNow, at: h.valid_at });
  let low = points[0]!, lowFeelValue = Infinity, chill = false;
  for (const p of points) { const f = feelTemp(p.temp, p.wind); if (f.value < lowFeelValue) { lowFeelValue = f.value; low = p; chill = f.chill; } }
  const highPt = points.reduce<typeof points[number] | null>((m, p) => (m === null || p.temp > m.temp ? p : m), null);
  const high = highPt ? highPt.temp : null;
  const windMax = points.reduce<number | null>((m, p) => p.wind === null ? m : m === null ? p.wind : Math.max(m, p.wind), null);
  const ptys = [ptyNow, ...hours.map(h => h.pty ?? null)].filter((x): x is number => x !== null);
  const rain = ptys.some(p => RAIN_PTY.has(p)), snow = ptys.some(p => SNOW_PTY.has(p));
  const daytime = hours.filter(h => typeof h.sky === 'number' && kstHourOf(h.valid_at) >= 11 && kstHourOf(h.valid_at) <= 16);
  const sunny = !rain && !snow && daytime.length >= 2 && daytime.filter(h => h.sky === SKY_CLEAR).length * 2 >= daytime.length;
  const damp = hours.filter(h => typeof h.humidity_pct === 'number' && kstHourOf(h.valid_at) >= 11 && kstHourOf(h.valid_at) <= 16);
  const humid = !rain && !snow && damp.length >= 2 && damp.filter(h => (h.humidity_pct as number) >= HUMID_PCT).length * 2 >= damp.length;
  return {
    level: levelOf(lowFeelValue, high),
    rain, snow, sunny, humid,
    wind: windLevel(windMax), lowFeel: lowFeelValue, lowTemp: low.temp, lowAt: low.at, high, highAt: highPt ? highPt.at : null, windChill: chill, windMs: windMax,
    lowLevel: levelOf(lowFeelValue, low.temp), highLevel: high !== null ? levelOf(high, high) : null,
    hourly: hours.map(h => { const w = typeof h.wind_ms === 'number' ? h.wind_ms : windNow; return { at: h.valid_at, temp: h.temp_c as number, level: levelOf(feelTemp(h.temp_c as number, w).value, h.temp_c as number) }; }),
  };
}
