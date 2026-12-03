import { describe, expect, it } from 'vitest';
import { outfitLine } from './OutfitCard';
import type { OutfitAdvice } from './outfit';

const base: OutfitAdvice = { level: 'jacket', rain: false, snow: false, wind: 'weak', lowFeel: 14, lowTemp: 14, lowAt: null, high: 18, highAt: null, windChill: false, windMs: 2, lowLevel: 'jacket', highLevel: 'jacket', hourly: [] };
const at = (kstHour: number) => new Date(Date.UTC(2026, 3, 10, kstHour - 9)).toISOString();

describe('오늘 옷차림 한 문장(이유 + 할 일)', () => {
  it('비가 오면 비 안내가 먼저, 눈이면 눈길 안내', () => {
    expect(outfitLine({ ...base, rain: true }).text).toBe('오늘 비 소식이 있어요.\n우산을 챙기고 미끄러운 길을 조심하세요.');
    expect(outfitLine({ ...base, snow: true }).text).toBe('오늘 눈 소식이 있어요.\n미끄러운 길을 조심하세요.');
  });
  it('바람이 강하고 쌀쌀하면 바람 이유와 겉옷 안내', () => {
    const r = outfitLine({ ...base, wind: 'strong', windMs: 10, windChill: true });
    expect(r.text).toBe('바깥에 바람이 강하게 불어요.\n겉옷을 챙기세요.'); expect(r.windUsed).toBe(true);
  });
  it('매우 추우면 체감 온도와 패딩', () => {
    expect(outfitLine({ ...base, level: 'heavy', lowFeel: -15, lowTemp: -6, windChill: true, wind: 'slightly', windMs: 5 }).text).toBe('찬 바람 때문에 체감이 -15°예요.\n패딩을 입으세요.');
  });
  it('아침엔 쌀쌀하고 낮엔 따뜻하면 일교차 문장', () => {
    expect(outfitLine({ ...base, level: 'light', lowTemp: 14, lowAt: at(6), high: 24, highAt: at(14) }).text).toBe('아침엔 쌀쌀하고 낮엔 따뜻해요.\n얇은 겉옷 하나 챙기세요.');
  });
  it('더운 날은 낮 최고 기온과 물', () => {
    expect(outfitLine({ ...base, level: 'veryHot', lowFeel: 25, high: 33 }).text).toBe('낮에 33°까지 올라가요.\n가볍게 입고 물을 챙기세요.');
    expect(outfitLine({ ...base, level: 'none', lowFeel: 25, high: 26 }).text).toBe('가볍게 입어도 되는 날씨예요.');
  });
});
