import { describe, expect, it } from 'vitest';
import { hoursPerDayRange, kwhRange } from './Plan';

describe('전기 예상 안내의 표현', () => {
  it('사용량은 5kWh 단위 범위로 말한다', () => {
    expect(kwhRange(47.3)).toBe('45~50kWh');
    expect(kwhRange(-49.8)).toBe('45~50kWh');
    expect(kwhRange(45)).toBe('45kWh');
    expect(kwhRange(1200.4)).toBe('1,200~1,205kWh');
  });
  it('냉방 시간은 하루 단위 정수 범위로 말한다', () => {
    expect(hoursPerDayRange(2.3)).toBe('2~3시간');
    expect(hoursPerDayRange(-2)).toBe('2시간');
    expect(hoursPerDayRange(0.4)).toBe('1시간 안쪽');
    expect(hoursPerDayRange(0)).toBe('1시간 안쪽');
  });
});
