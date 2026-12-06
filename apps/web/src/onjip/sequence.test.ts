import { describe, expect, it } from 'vitest';
import type { HomeResponse } from '../contracts';
import { actionSequence } from './sequence';

const at = (h: number) => new Date(Date.UTC(2026, 11, 5, h)).toISOString();
const hour = (h: number, t: number) => ({ valid_at: at(h), temp_c: t }) as never;
const home = (action: string, secondary: string | null, indoor: number | null) => ({
  generated_at: at(8),
  recommendation: { action_code: action, secondary_action: secondary, reason_codes: [] },
  indoor: indoor === null ? null : { quality: 'valid', temperature_c: indoor, entered_at: at(8) },
}) as unknown as HomeResponse;
const seq = (h: HomeResponse, hours: never[], tag: string | null, hot: never | null = null) => actionSequence(h, hours, tag, hot, '제목').map(i => `${i.when} ${i.what}`);

describe('actionSequence', () => {
  it('지금 추천만 있으면 목록을 만들지 않는다(카드와 같은 말이라서)', () => {
    expect(seq(home('VENTILATE', null, null), [hour(12, 30)], '환기')).toEqual([]);
  });
  it('보조 행동이 냉방이면 가장 더운 시각과 함께 이어서 보여 준다', () => {
    expect(seq(home('VENTILATE', 'USE_COOLING', null), [hour(12, 33)], '환기', hour(12, 33))).toHaveLength(2);
    expect(seq(home('VENTILATE', 'USE_COOLING', null), [hour(12, 33)], '환기', hour(12, 33))[0]).toBe('지금 환기');
  });
  it('더운 시각을 모르면 시각 대신 "이어서"라고만 한다', () => {
    expect(seq(home('BLOCK_HEAT', 'USE_COOLING', null), [], '열기 차단')).toEqual(['지금 열기 차단', '이어서 냉방']);
  });
  it('집 안 온도가 있고 바깥이 더 시원해지는 시간이 있으면 환기를 이어서 보여 준다', () => {
    expect(seq(home('BLOCK_HEAT', null, 27), [hour(9, 30), hour(12, 25)], '열기 차단')).toHaveLength(2);
  });
  it('집 안 온도가 없으면 환기 항목을 만들지 않는다', () => {
    expect(seq(home('BLOCK_HEAT', null, null), [hour(12, 20)], '열기 차단')).toEqual([]);
  });
  it('창문을 닫아야 하는 날에는 환기를 만들지 않는다', () => {
    expect(seq(home('CLOSE_WINDOW', null, 27), [hour(12, 20)], '창문 닫기')).toEqual([]);
  });
  it('정보가 부족하면 만들지 않는다', () => {
    expect(seq(home('HOLD_DATA_MISSING', 'USE_COOLING', 27), [hour(12, 20)], null)).toEqual([]);
  });
});
