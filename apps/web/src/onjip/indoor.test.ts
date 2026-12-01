// 실내 상태·실내외 차이 계산: 새 기준 숫자 없이 서버 권고와 두 온도의 뺄셈만 쓴다.
import { describe, expect, it } from 'vitest';
import { makeMockHome } from './../mock';
import { indoorState } from './indoor';

describe('indoorState', () => {
  it('폭염·더위 권고면 더워요, 그 밖에는 신호 없음. 유지 권고(KEEP_SETTING)를 쾌적으로 단정하지 않는다', () => {
    expect(indoorState(makeMockHome('cooling_required')).kind).toBe('hot');
    expect(indoorState(makeMockHome('heat_alert')).kind).toBe('hot');
    expect(indoorState(makeMockHome('laundry_ok')).kind).toBe('neutral'); // KEEP_SETTING = 권할 조건이 확인되지 않음
    expect(indoorState(makeMockHome('tropical_night')).kind).toBe('neutral'); // 밤새 식지 않는 밤도 KEEP_SETTING일 수 있다
    expect(indoorState(makeMockHome('ventilate_ok')).kind).toBe('neutral');
  });
  it('냉방기가 없는 집의 더위 주의(HEAT_WARNING)도 더워요', () => {
    const h = makeMockHome('heat_guardrail');
    h.recommendation.action_code = 'HEAT_WARNING'; h.recommendation.reason_codes = ['HEAT_RISK_GUARDRAIL', 'COOLING_UNAVAILABLE'];
    expect(indoorState(h).kind).toBe('hot');
  });
});
