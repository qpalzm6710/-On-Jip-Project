// 체감 탭용 집계: 서버 기록(/api/v1/history)의 체감 응답(comfort)만 쓴다. 응답이 없는 시간·날은 '좋아요'로 세지 않는다.
//  hot = 더워요, ok = 좋아요, cold = 추워요. 시각은 모두 한국 시각이다.
import type { Moment } from './record';

export type Feeling = 'hot' | 'ok' | 'cold';
export const FEELINGS: Feeling[] = ['hot', 'ok', 'cold'];
export type Answer = { id: string; at: string; day: string; time: string; feeling: Feeling };

/** 패턴을 보여 주려면 전체 응답이 이만큼은 쌓여야 한다(임시 기준: 확정되면 바꾼다). */
export const MIN_PATTERN = 7;
/** 더위 경향 문장을 만들 최소 '더워요' 응답 수(임시 기준). */
export const MIN_HOT_TREND = 3;
/** 마지막 응답이 이만큼 오래됐으면 알려 준다. */
export const STALE_DAYS = 14;

export const answersOf = (ms: Moment[]): Answer[] =>
  ms.filter(m => m.group === 'feel' && (m.kind === 'hot' || m.kind === 'ok' || m.kind === 'cold'))
    .map(m => ({ id: m.id, at: m.at, day: m.day, time: m.time, feeling: m.kind as Feeling }));

export type Counts = Record<Feeling, number> & { total: number };
export function countOf(list: Answer[]): Counts {
  const c: Counts = { hot: 0, ok: 0, cold: 0, total: list.length };
  for (const a of list) c[a.feeling]++;
  return c;
}

const keyFromUtc = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
/** 오늘(YYYY-MM-DD)이 속한 주(일~토)의 날짜 키 7개. */
export function weekKeys(todayKey: string): string[] {
  const [y, m, d] = todayKey.split('-').map(Number) as [number, number, number];
  const base = Date.UTC(y, m - 1, d);
  const dow = new Date(base).getUTCDay();
  return Array.from({ length: 7 }, (_, i) => keyFromUtc(new Date(base + (i - dow) * 86_400_000)));
}

/** 날짜(최근 먼저)별 묶음. 각 묶음 안은 시간이 늦은 것이 위. */
export function groupByDay(list: Answer[]): { day: string; items: Answer[] }[] {
  const map = new Map<string, Answer[]>();
  for (const a of list) map.set(a.day, [...(map.get(a.day) ?? []), a]);
  return [...map.entries()].sort((x, y) => (x[0] < y[0] ? 1 : -1)).map(([day, items]) => ({ day, items: items.sort((p, q) => Date.parse(q.at) - Date.parse(p.at)) }));
}

export type Part = 'dawn' | 'day' | 'evening' | 'night';
export const PARTS: Part[] = ['dawn', 'day', 'evening', 'night'];
export const PART_LABEL: Record<Part, string> = { dawn: '아침', day: '낮', evening: '저녁', night: '밤' };
export const PART_HOURS: Record<Part, string> = { dawn: '5–10시', day: '10–17시', evening: '17–22시', night: '22–5시' };
export function partOf(iso: string): Part {
  const h = (new Date(iso).getUTCHours() + 9) % 24;
  return h >= 5 && h < 10 ? 'dawn' : h >= 10 && h < 17 ? 'day' : h >= 17 && h < 22 ? 'evening' : 'night';
}

export type Pattern = { kind: 'need'; have: number; need: number } | { kind: 'ok'; byPart: Record<Part, Counts>; total: number; trend: string | null };
/** 시간대별 응답 분포. 응답이 모자라면 분석하지 않는다. 경향 문장은 '더워요' 응답이 한 시간대에 뚜렷이 몰릴 때만 만든다. */
export function patternOf(list: Answer[]): Pattern {
  if (list.length < MIN_PATTERN) return { kind: 'need', have: list.length, need: MIN_PATTERN };
  const byPart = Object.fromEntries(PARTS.map(p => [p, countOf(list.filter(a => partOf(a.at) === p))])) as Record<Part, Counts>;
  const ranked = PARTS.map(p => ({ p, hot: byPart[p].hot })).sort((a, b) => b.hot - a.hot);
  const [top, second] = [ranked[0]!, ranked[1]!];
  const trend = top.hot >= MIN_HOT_TREND && top.hot > second.hot ? `더워요 응답은 ${PART_LABEL[top.p]}에 가장 많았어요 (${top.hot}회).` : null;
  return { kind: 'ok', byPart, total: list.length, trend };
}
