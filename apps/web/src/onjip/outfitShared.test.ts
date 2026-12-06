// F-013: 아침 옷차림 알림(서버)과 화면이 같은 문장을 내는지 본다.
// 사례는 서버 시험(tests/unit/test_outfit.py)과 함께 쓰는 파일 하나(fixtures/outfit-lines.json)에 있다. 문구나 순서를 바꾸면 이 파일과 서버(app/outfit.py)도 함께 바꾼다.
import { describe, expect, it } from 'vitest';
import shared from './fixtures/outfit-lines.json?raw';
import { outfitLine } from './OutfitCard';
import type { OutfitAdvice, OutfitLevel } from './outfit';

type SharedCase = {
  name: string; text: string;
  advice: { level: OutfitLevel; rain: boolean; snow: boolean; wind: OutfitAdvice['wind']; lowFeel: number; lowTemp: number; lowAtKstHour: number | null; high: number; highAtKstHour: number | null; windChill: boolean; sunny: boolean; humid: boolean };
};
const cases = (JSON.parse(shared) as { cases: SharedCase[] }).cases;
const at = (kstHour: number | null) => (kstHour === null ? null : new Date(Date.UTC(2026, 3, 10, kstHour - 9)).toISOString());

describe('오늘 옷차림 한 문장: 알림(서버)과 같은 사례', () => {
  it('사례 파일을 읽었다', () => { expect(cases.length).toBeGreaterThan(20); });
  it.each(cases)('$name', ({ advice: a, text }) => {
    const advice: OutfitAdvice = {
      level: a.level, rain: a.rain, snow: a.snow, wind: a.wind, lowFeel: a.lowFeel, lowTemp: a.lowTemp, lowAt: at(a.lowAtKstHour), high: a.high, highAt: at(a.highAtKstHour),
      windChill: a.windChill, sunny: a.sunny, humid: a.humid, windMs: null, lowLevel: a.level, highLevel: null, hourly: [],
    };
    // 화면은 이유와 할 일 사이에서 줄을 바꾸고, 알림은 한 칸 띄운다.
    expect(outfitLine(advice).text.replace(/\n/g, ' ')).toBe(text);
  });
});
