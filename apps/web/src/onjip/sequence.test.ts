import { describe, expect, it } from 'vitest';
import type { HomeResponse } from '../contracts';
import { actionSequence } from './sequence';

const at = (h: number) => new Date(Date.UTC(2026, 11, 5, h)).toISOString();
const now = (action: string) => ({ at: null, action_code: action, basis: 'now', temp_c: null, muggy: false });
const vent = (h: number | null, t: number | null, muggy = false) => ({ at: h === null ? null : at(h), action_code: 'VENTILATE', basis: 'forecast_ventilation', temp_c: t, muggy });
const cooling = { at: null, action_code: 'USE_COOLING', basis: 'secondary_cooling', temp_c: null, muggy: false };
const home = (action: string, timeline: unknown[] | undefined, secondary: string | null = null) => ({
  generated_at: at(8),
  recommendation: { action_code: action, secondary_action: secondary, reason_codes: [] },
  timeline,
}) as unknown as HomeResponse;
const items = (h: HomeResponse, tag: string | null) => actionSequence(h, tag, '제목');
const seq = (h: HomeResponse, tag: string | null) => items(h, tag).map(i => `${i.when} ${i.what}`);

describe('actionSequence (서버의 timeline 을 그대로 옮긴다)', () => {
  it('서버가 빈 목록을 주면 만들지 않는다', () => {
    expect(seq(home('VENTILATE', []), '환기')).toEqual([]);
  });
  it('timeline 이 없는 응답(예시 자료)에서도 화면이 계산해서 채우지 않는다', () => {
    expect(seq(home('BLOCK_HEAT', undefined), '열기 차단')).toEqual([]);
  });
  it('예보로 찾은 환기 시각을 서버 값 그대로 보여 준다', () => {
    const [first, second] = items(home('BLOCK_HEAT', [now('BLOCK_HEAT'), vent(13, 23)]), '열기 차단'); // 13:00 UTC = 22:00 KST
    expect(`${first.when} ${first.what}`).toBe('지금 열기 차단');
    expect(`${second.when} ${second.what}`).toBe('오후 10시부터 환기');
    expect(second.body).toBe('바깥이 23°까지 내려갈 것으로 예보됐어요. 집 안이 덥다면 그때 창문을 열어 보세요.');
  });
  it('바깥 공기가 조금 습하면 그 말을 덧붙인다', () => {
    expect(items(home('BLOCK_HEAT', [now('BLOCK_HEAT'), vent(13, 23, true)]), '열기 차단')[1].body).toContain('꿉꿉할 수 있어요');
  });
  it('함께 낸 냉방은 시각을 붙이지 않고 "지금"으로 보여 준다', () => {
    expect(seq(home('CLOSE_WINDOW', [now('CLOSE_WINDOW'), cooling], 'USE_COOLING'), '창문 닫기')).toEqual(['지금 창문 닫기', '지금 냉방']);
  });
  it('시각이나 예보 기온이 빠진 환기 항목은 지어내지 않고 뺀다', () => {
    expect(seq(home('BLOCK_HEAT', [now('BLOCK_HEAT'), vent(null, 23)]), '열기 차단')).toEqual([]);
    expect(seq(home('BLOCK_HEAT', [now('BLOCK_HEAT'), vent(13, null)]), '열기 차단')).toEqual([]);
  });
  it('지금 추천에 이름표가 없어도(지금은 바꿀 것이 없어요) 이어서 할 일은 보여 준다', () => {
    expect(seq(home('KEEP_SETTING', [now('KEEP_SETTING'), vent(13, 23)]), null)).toEqual(['지금 ', '오후 10시부터 환기']);
  });
  it('첫 줄이 지금 추천이 아닌 목록은 쓰지 않는다', () => {
    expect(seq(home('BLOCK_HEAT', [vent(13, 23), cooling]), '열기 차단')).toEqual([]);
  });
});
