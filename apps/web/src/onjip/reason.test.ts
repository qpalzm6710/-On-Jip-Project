import { describe, expect, it } from 'vitest';
import { makeMockHome } from '../mock';
import { reasonOf } from './reason';

describe('reasonOf', () => {
  it('서버 이유 코드를 짧은 말로 바꾸고, 모르는 코드는 지어내지 않는다', () => {
    expect(reasonOf(makeMockHome('ventilate_ok'))).toBe('바깥이 더 시원해요');
    expect(reasonOf(makeMockHome('rain_block'))).toBe('비가 와요');
    expect(reasonOf(makeMockHome('laundry_ok'))).toBeNull(); // NO_CONDITION_MATCHED
  });
});
