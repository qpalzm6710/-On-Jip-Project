// 실내 상태·실내외 차이 계산: 새 기준 숫자 없이 서버 권고와 두 온도의 뺄셈만 쓴다.
import { describe, expect, it } from 'vitest';
import { makeMockHome } from './../mock';
import { indoorState } from './indoor';

describe('indoorState', () => {
  it('폭염·더위 권고면 더워요, 유지 권고면 쾌적해요, 그 밖에는 보통이에요', () => {
    expect(indoorState(makeMockHome('cooling_required')).kind).toBe('hot');
    expect(indoorState(makeMockHome('heat_alert')).kind).toBe('hot');
    expect(indoorState(makeMockHome('laundry_ok')).kind).toBe('comfy'); // KEEP_SETTING
    expect(indoorState(makeMockHome('ventilate_ok')).kind).toBe('neutral');
  });
});
