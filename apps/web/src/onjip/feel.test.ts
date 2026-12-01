import { describe, expect, it } from 'vitest';
import { answersOf, countOf, groupByDay, partOf, patternOf, weekKeys, type Answer } from './feel';
import type { Moment } from './record';

const a = (i: number, hourZ: string, feeling: Answer['feeling'], day = '2026-11-24'): Answer => ({ id: `a${i}`, at: `${day}T${hourZ}:00:00Z`, day, time: '', feeling });

describe('체감 집계', () => {
  it('체감 응답만 고르고, 행동 기록은 세지 않는다', () => {
    const ms: Moment[] = [
      { id: '1', at: '2026-11-24T06:00:00Z', day: '2026-11-24', time: '15:00', kind: 'hot', group: 'feel', text: '' },
      { id: '2', at: '2026-11-24T07:00:00Z', day: '2026-11-24', time: '16:00', kind: 'vent', group: 'act', text: '' },
    ];
    expect(answersOf(ms)).toHaveLength(1);
  });
  it('이번 주는 일요일부터 토요일까지다', () => {
    expect(weekKeys('2026-11-24')).toEqual(['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']);
  });
  it('시간대는 한국 시각 기준이다', () => {
    expect(partOf('2026-11-24T00:00:00Z')).toBe('dawn'); // 한국 9시
    expect(partOf('2026-11-24T03:00:00Z')).toBe('day'); // 한국 12시
    expect(partOf('2026-11-24T14:00:00Z')).toBe('night'); // 한국 23시
  });
  it('날짜별로 묶고 최근 응답이 위에 온다', () => {
    const g = groupByDay([a(1, '03', 'hot', '2026-11-23'), a(2, '03', 'ok'), a(3, '09', 'cold')]);
    expect(g.map(x => x.day)).toEqual(['2026-11-24', '2026-11-23']);
    expect(g[0]!.items.map(x => x.id)).toEqual(['a3', 'a2']);
  });
  it('응답이 모자라면 패턴을 만들지 않는다', () => {
    expect(patternOf([a(1, '11', 'hot'), a(2, '11', 'hot')])).toEqual({ kind: 'need', have: 2, need: 7 });
  });
  it('저녁에 더워요가 몰리면 경향을 말하고, 응답하지 않은 시간은 세지 않는다', () => {
    const list = [1, 2, 3, 4].map(i => a(i, '09', 'hot')).concat([a(5, '03', 'ok'), a(6, '03', 'ok'), a(7, '03', 'cold')]); // 09Z=18시 저녁
    const p = patternOf(list);
    expect(p.kind).toBe('ok');
    if (p.kind === 'ok') { expect(p.trend).toBe('더워요 응답은 저녁에 가장 많았어요 (4회).'); expect(p.byPart.night.total).toBe(0); expect(countOf(list).total).toBe(7); }
  });
});
