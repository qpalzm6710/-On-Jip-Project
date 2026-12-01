import { describe, expect, it } from 'vitest';
import { ERAS, eraLabel, eraOf } from './era';

describe('연식 구간(era_code)', () => {
  it('서버 모델의 구간과 같다(경계 포함): A≤1990, B≤2000, C≤2009, D≤2017, E≥2018', () => {
    const cases: [number, string][] = [[1962, 'A'], [1990, 'A'], [1991, 'B'], [2000, 'B'], [2001, 'C'], [2009, 'C'], [2010, 'D'], [2015, 'D'], [2017, 'D'], [2018, 'E'], [2026, 'E']];
    for (const [y, c] of cases) expect(eraOf(y), String(y)).toBe(c);
  });
  it('2015년은 2010~2017년 구간(D)이다', () => { expect(eraOf(2015)).toBe('D'); expect(eraLabel('D')).toBe('2010~2017년'); });
  it('구간은 다섯 개뿐이다(모델에 없는 구간을 만들지 않는다)', () => { expect(ERAS.map(e => e.code)).toEqual(['A', 'B', 'C', 'D', 'E']); });
});
