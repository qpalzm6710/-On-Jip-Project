// 열환경 수준 계산: 새 기준 숫자 없이 하루 변화 안의 상대 위치, 서버 권고, 모델이 주는 수준만 쓴다.
import { describe, expect, it } from 'vitest';
import { makeMockHome } from '../mock';
import type { IndoorPrediction } from './predict';
import { periodOf, relativeLevel, thermalView } from './thermal';

const at = (kstHour: number) => new Date(Date.UTC(2026, 7, 3, kstHour - 9, 0, 0)).toISOString();
const sample = (pts: [number, number][]): IndoorPrediction => ({ kind: 'sample', points: pts.map(([h, t]) => ({ validAt: at(h), tempC: t })) });

describe('relativeLevel', () => {
  it('하루 범위를 세 구간으로 나누고, 변화가 거의 없으면 보통', () => {
    expect(relativeLevel(20, 20, 30)).toBe('low');
    expect(relativeLevel(25, 20, 30)).toBe('mid');
    expect(relativeLevel(30, 20, 30)).toBe('high');
    expect(relativeLevel(25, 25, 25.2)).toBe('mid');
  });
});
describe('periodOf (한국 시각)', () => {
  it('오전·오후·저녁으로 나누고 새벽은 제외', () => {
    expect(periodOf(at(9))).toBe('morning');
    expect(periodOf(at(14))).toBe('afternoon');
    expect(periodOf(at(20))).toBe('evening');
    expect(periodOf(at(3))).toBeNull();
  });
});
describe('thermalView', () => {
  const home = makeMockHome('ventilate_ok');
  it('예시 예측: 현재 수준과 시간대별 수준, 가장 높은 시간대를 안내한다', () => {
    const v = thermalView(home, sample([[9, 24], [14, 31], [20, 27]]));
    expect(v.source).toBe('sample');
    expect(v.current).toBe('low');
    expect(v.periods.map(p => p.level)).toEqual(['low', 'high', 'mid']);
    expect(v.peak).toBe('afternoon');
  });
  it('예시 예측이라도 서버 권고가 더위를 말하면 지금은 높음으로 보여 준다(시간대별 예시 모양은 그대로)', () => {
    const v = thermalView(makeMockHome('cooling_required'), sample([[9, 24], [14, 31], [20, 27]]));
    expect(v.current).toBe('high');
    expect(v.periods.map(p => p.level)).toEqual(['low', 'high', 'mid']);
  });
  it('데이터가 없는 시간대는 비운다', () => {
    const v = thermalView(home, sample([[14, 31], [15, 30]]));
    expect(v.periods.find(p => p.key === 'morning')?.level).toBeNull();
  });
  it('예측 모델이 수준을 직접 주면 그 값을 쓴다', () => {
    const v = thermalView(home, { kind: 'model', modelVersion: 'x', points: [{ validAt: at(14), tempC: 25, level: 'high' }] });
    expect(v.source).toBe('model');
    expect(v.current).toBe('high');
  });
  it('예측이 없으면 서버 권고(더위)만으로 지금을 보여 주고 시간대별은 비운다', () => {
    const v = thermalView(makeMockHome('cooling_required'), { kind: 'unavailable' });
    expect(v).toMatchObject({ source: 'server', current: 'high', peak: null });
    expect(v.periods.every(p => p.level === null)).toBe(true);
  });
  it('예측도 서버 신호도 없으면 아무것도 지어내지 않는다', () => {
    expect(thermalView(makeMockHome('ventilate_ok'), { kind: 'unavailable' })).toMatchObject({ source: 'none', current: null });
  });
  it('유지 권고(KEEP_SETTING)는 쾌적 판정이 아니므로 수준을 만들지 않는다', () => {
    expect(thermalView(makeMockHome('laundry_ok'), { kind: 'unavailable' })).toMatchObject({ source: 'none', current: null });
    expect(thermalView(makeMockHome('tropical_night'), { kind: 'unavailable' })).toMatchObject({ source: 'none', current: null });
  });
  // D-051·D-055·D-058: 서버가 추정 열환경을 주면 그것을 쓴다.
  const thermal = (over: object = {}) => ({
    valid: true, model_version: '2026-11-18', scenario: 'NOAC_NIGHTVENT', current: 'high' as const, reason: null, inputs_used: [], used_for_advice: false, sample: true,
    periods: [{ key: 'morning' as const, level: 'high' as const, relative: 'low' as const }, { key: 'afternoon' as const, level: 'high' as const, relative: 'high' as const }, { key: 'evening' as const, level: 'high' as const, relative: 'mid' as const }],
    current_relative: 'mid' as const, peak_period: 'afternoon' as const, ...over,
  });
  it('서버의 추정이 있으면 화면이 만든 예시보다 먼저 쓰고, 그날 안의 상대 수준을 함께 싣는다', () => {
    const home = makeMockHome('ventilate_ok');
    home.indoor_thermal = thermal();
    const v = thermalView(home, { kind: 'sample', points: [{ validAt: '2026-08-03T03:00:00Z', tempC: 20 }] });
    expect(v).toMatchObject({ source: 'sample', fromServer: true, current: 'high', peak: 'afternoon', currentRelative: 'mid' });
    expect(v.periods.map(p => [p.level, p.relative])).toEqual([['high', 'low'], ['high', 'high'], ['high', 'mid']]);
  });
  it('운영(예시가 아닌) 추정은 model 로 표시한다', () => {
    const home = makeMockHome('ventilate_ok');
    home.indoor_thermal = thermal({ sample: false, periods: [], current_relative: null, peak_period: null });
    expect(thermalView(home, { kind: 'unavailable' })).toMatchObject({ source: 'model', current: 'high', peak: null });
  });
  it('서버가 계산하지 못했으면 사유를 전하고 수준을 지어내지 않는다', () => {
    const home = makeMockHome('ventilate_ok');
    home.indoor_thermal = thermal({ valid: false, current: null, reason: 'OUT_OF_SEASON', periods: [], current_relative: null, peak_period: null, sample: false });
    const v = thermalView(home, { kind: 'sample', points: [{ validAt: '2026-08-03T03:00:00Z', tempC: 31 }] });
    expect(v).toMatchObject({ source: 'none', current: null, reason: 'OUT_OF_SEASON' });
    expect(v.periods.every(p => p.level === null)).toBe(true);
  });
});
