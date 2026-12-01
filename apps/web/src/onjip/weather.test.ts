import { describe, expect, it } from 'vitest';
import type { HomeResponse } from '../contracts';
import { makeMockHome } from '../mock';
import { skinOf } from './weather';

const withPty = (h: HomeResponse, pty: number): HomeResponse => ({ ...h, outdoor: { ...h.outdoor, values: { ...h.outdoor.values, pty: { ...h.outdoor.values.pty!, value: pty, quality: 'valid' } } } });

describe('날씨에 맞춘 분위기', () => {
  it('비 오는 상황은 rain, 눈 코드(3·7)는 snow, 비와 눈 섞임(2)은 rain', () => {
    const rain = makeMockHome('rain_block');
    expect(skinOf(rain)).toBe('rain');
    expect(skinOf(withPty(rain, 3))).toBe('snow');
    expect(skinOf(withPty(rain, 7))).toBe('snow');
    expect(skinOf(withPty(rain, 2))).toBe('rain');
  });
  it('비가 오지 않으면 폭염 주의는 heat, 그 밖은 clear(밤이라고 색이 따로 바뀌지는 않는다)', () => {
    expect(skinOf(makeMockHome('heat_alert'))).toBe('heat');
    expect(skinOf(makeMockHome('ventilate_ok'))).toBe('clear');
  });
  it('비가 오면 비가 우선이고, 값이 없으면 효과를 지어내지 않는다', () => {
    expect(skinOf(makeMockHome('rain_block'))).toBe('rain');
    const none = makeMockHome('ventilate_ok');
    const missing = { ...none, outdoor: { ...none.outdoor, values: { ...none.outdoor.values, pty: { ...none.outdoor.values.pty!, value: null, quality: 'missing' as const } } } } as HomeResponse;
    expect(skinOf(missing)).toBe('clear');
  });
});
