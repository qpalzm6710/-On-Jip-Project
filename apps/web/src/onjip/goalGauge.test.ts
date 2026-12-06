import { describe, expect, it } from 'vitest';
import { hasCoolingMargin, SAMPLE_PLAN } from './Plan';
import { markerPercent, zoneOf } from './GoalGauge';

describe('홈 냉방 한 줄 안내', () => {
  it('하루 냉방 시간이 계산된 계획에서만 보인다', () => {
    expect(hasCoolingMargin(SAMPLE_PLAN)).toBe(true);
    expect(hasCoolingMargin(undefined)).toBe(false);
    expect(hasCoolingMargin({ ...SAMPLE_PLAN, delta_cooling_hours_per_day: null })).toBe(false);
    expect(hasCoolingMargin({ ...SAMPLE_PLAN, budget_too_low: true })).toBe(false);
    expect(hasCoolingMargin({ ...SAMPLE_PLAN, budget_won: null })).toBe(false);
  });
});

describe('목표 게이지', () => {
  it('목표의 80% 미만은 초록, 80~100%는 노랑, 넘으면 빨강', () => {
    expect(zoneOf(0.57)).toBe('ok');
    expect(zoneOf(0.8)).toBe('near');
    expect(zoneOf(1)).toBe('near');
    expect(zoneOf(1.01)).toBe('over');
  });
  it('목표(100%)는 띠의 80% 지점이고 띠를 벗어나지 않는다', () => {
    expect(markerPercent(1)).toBeCloseTo(80);
    expect(markerPercent(0)).toBe(0);
    expect(markerPercent(3)).toBe(100);
  });
});
