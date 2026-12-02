import { describe, expect, it } from 'vitest';
import { feelTemp, levelOf, OUTFIT_ASSUMED, windLevel } from './outfit';

describe('오늘 옷차림 기준', () => {
  it('겨울철 체감온도는 기온 10°C 이하이고 풍속 1.3m/s 이상일 때만 계산한다(기상청 계산식)', () => {
    expect(feelTemp(15, 8)).toEqual({ value: 15, chill: false }); // 기온이 높으면 기온 그대로
    expect(feelTemp(5, 1)).toEqual({ value: 5, chill: false }); // 바람이 약하면 기온 그대로
    expect(feelTemp(5, null)).toEqual({ value: 5, chill: false }); // 바람 값이 없으면 지어내지 않는다
    const f = feelTemp(0, 5); // 0°C, 5m/s(18km/h): 기상청 식으로 약 -4.9°C
    expect(f.chill).toBe(true);
    expect(f.value).toBeCloseTo(-4.9, 0);
    expect(feelTemp(5, 5).value).toBeLessThan(5); // 바람이 있으면 체감이 더 낮다
  });
  it('바람 세기는 기상청 예보용어를 따른다(4m/s 미만 약함, 4~9 약간 강함, 9 이상 강함)', () => {
    expect(windLevel(null)).toBeNull();
    expect(windLevel(3.9)).toBe('weak'); expect(windLevel(4)).toBe('slightly'); expect(windLevel(8.9)).toBe('slightly'); expect(windLevel(9)).toBe('strong');
  });
  it('옷 단계는 가정값 경계에서 바뀐다(공식 기준이 아니라 임시 기준)', () => {
    const a = OUTFIT_ASSUMED;
    expect(levelOf(a.heavy - 0.1, 10)).toBe('heavy'); expect(levelOf(a.heavy, 10)).toBe('coat');
    expect(levelOf(a.coat, 20)).toBe('jacket'); expect(levelOf(a.jacket, 24)).toBe('light');
    expect(levelOf(a.light, 25)).toBe('none');
    expect(levelOf(25, a.hot)).toBe('hot'); expect(levelOf(25, a.veryHot)).toBe('veryHot');
    expect(levelOf(25, null)).toBe('none'); // 최고 기온 값이 없으면 더운 날로 단정하지 않는다
  });
});
