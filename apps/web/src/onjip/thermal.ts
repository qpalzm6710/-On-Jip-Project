// 실내 열환경 수준(낮음 / 보통 / 높음)과 시간대별(오전·오후·저녁) 변화. 추정한 실내 온도는 화면에 숫자로 보여 주지 않기로 했다(멘토 피드백).
// 내부의 추정 온도(predict.ts)는 그대로 두고, 화면에는 수준만 내보낸다.
//  - 예측 모델이 수준을 직접 주면(IndoorPoint.level) 그 값을 쓴다. 연결 지점은 predict.ts.
//  - 지금의 데모 예시는 하루 변화 안에서 상대적으로 세 구간으로 나눈 값이다(예시 표시 필수). 새 기준 숫자는 만들지 않는다.
//  - 예측이 없으면(실서버) 서버 권고가 말하는 상태(더위·쌀쌀함)로만 '현재'를 보여 주고, 시간대별은 비운다. 권고가 상태를 말하지 않으면 비운다.
import type { HomeResponse } from '../contracts';
import { indoorState } from './indoor';
import type { IndoorPrediction } from './predict';

export type Level = 'low' | 'mid' | 'high';
export type PeriodKey = 'morning' | 'afternoon' | 'evening';
export type ThermalView = {
  source: 'sample' | 'model' | 'server' | 'none';
  current: Level | null;
  periods: { key: PeriodKey; level: Level | null; relative?: Level | null }[];
  peak: PeriodKey | null; // 열환경이 '높음'인 첫 시간대(서버 값이 있으면 그날 가장 더운 시간대)
  currentRelative?: Level | null; // 그날 안에서 지금이 어느 정도인가(D-058). 표시용
  reason?: string | null; // 서버가 계산하지 못한 사유 코드(D-051)
  fromServer?: boolean; // 서버의 추정(D-051·D-055)인가. 화면이 만든 예시와 설명 문구가 다르다
};

const kstHour = (iso: string) => (new Date(iso).getUTCHours() + 9) % 24;
// 시간대의 한국 시각 범위(끝은 포함하지 않는다). 경계 5·12·18시는 확정값이다(DECISIONS D-091).
// 서버 설정(config/rules_v0.yaml 의 indoor_estimate.day_periods)과 같은 숫자인지 tests/unit/test_indoor_estimate.py 가 확인한다.
export const PERIOD_HOURS: Record<PeriodKey, [number, number]> = { morning: [5, 12], afternoon: [12, 18], evening: [18, 24] };
export const periodOf = (iso: string): PeriodKey | null => {
  const h = kstHour(iso);
  return (Object.keys(PERIOD_HOURS) as PeriodKey[]).find(key => h >= PERIOD_HOURS[key][0] && h < PERIOD_HOURS[key][1]) ?? null;
};
/** 지금(한국 시각)이 그 시간대의 끝을 지났는가. */
export const periodPassed = (key: PeriodKey, nowIso: string) => kstHour(nowIso) >= PERIOD_HOURS[key][1];
const ORDER: PeriodKey[] = ['morning', 'afternoon', 'evening'];
const RANK: Record<Level, number> = { low: 0, mid: 1, high: 2 };

/** 값 하나를 하루 범위 안의 상대 위치(세 구간)로 나눈다. 변화가 거의 없으면 보통. */
export function relativeLevel(v: number, min: number, max: number): Level {
  if (max - min < 0.5) return 'mid';
  const f = (v - min) / (max - min);
  return f < 1 / 3 ? 'low' : f < 2 / 3 ? 'mid' : 'high';
}

/** 서버 권고가 말하는 지금 상태 → 수준. 신호가 없으면 지어내지 않고 null(유지 권고 KEEP_SETTING도 신호 없음이다). */
function serverLevel(home: HomeResponse): Level | null {
  const s = indoorState(home);
  return s.kind === 'hot' ? 'high' : s.kind === 'cool' ? 'low' : null;
}

export function thermalView(home: HomeResponse, prediction: IndoorPrediction): ThermalView {
  // 서버가 추정 열환경을 주면 그것이 먼저다(D-051·D-055·D-058). 추정 온도 숫자는 응답에 없다.
  const server = home.indoor_thermal;
  if (server?.valid && server.current) {
    const byKey = new Map((server.periods ?? []).map(p => [p.key, p]));
    return {
      source: server.sample ? 'sample' : 'model',
      current: server.current,
      periods: ORDER.map(key => ({ key, level: byKey.get(key)?.level ?? null, relative: byKey.get(key)?.relative ?? null })),
      peak: server.peak_period ?? null,
      currentRelative: server.current_relative ?? null,
      fromServer: true,
    };
  }
  if (server && !server.valid) {
    const current = serverLevel(home);
    return { source: current ? 'server' : 'none', current, periods: ORDER.map(key => ({ key, level: null })), peak: null, reason: server.reason ?? null };
  }
  if (prediction.kind !== 'unavailable' && prediction.points.length > 0) {
    const pts = prediction.points;
    const temps = pts.map(p => p.tempC), min = Math.min(...temps), max = Math.max(...temps);
    const levelOf = (p: (typeof pts)[number]) => p.level ?? relativeLevel(p.tempC, min, max);
    const periods = ORDER.map(key => {
      const inKey = pts.filter(p => periodOf(p.validAt) === key);
      const level = inKey.length ? inKey.map(levelOf).reduce((a, b) => (RANK[b] > RANK[a] ? b : a)) : null; // 그 시간대에서 가장 높은 수준
      return { key, level };
    });
    // 데모 예시의 '지금'은 서버 권고가 더위·쌀쌀함을 말하면 그 판단을 따른다(예시 숫자가 서버 판단과 어긋나 보이지 않게). 모델이 주는 수준은 그대로 쓴다.
    const server = serverLevel(home);
    const current = prediction.kind === 'sample' && server !== null ? server : levelOf(pts[0]!);
    return { source: prediction.kind, current, periods, peak: periods.find(p => p.level === 'high')?.key ?? null };
  }
  const current = serverLevel(home);
  return { source: current ? 'server' : 'none', current, periods: ORDER.map(key => ({ key, level: null })), peak: null };
}
