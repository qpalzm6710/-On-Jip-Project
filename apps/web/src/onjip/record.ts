// 기록 화면용: 서버 기록(/history)에서 '시온 안에서 사용자가 실제로 한 활동'만 뽑아 날짜별로 자동으로 모은다. 새 값을 만들거나 빈 시간을 채우지 않는다.
//  - 체감 응답(더워요·괜찮아요·추워요) = 'feel', 안내에 대한 응답(했어요·어려워요·나중에)과 직접 입력한 집 안 온도 = 'act'.
//  - 시스템이 만든 안내(recommendation)는 활동이 아니므로 점으로 만들지 않는다(응답이 어떤 안내에 대한 것인지 문장에만 쓴다).
//  - 창문·에어컨의 실제 작동은 감지하지 않는다. '했다고 답했어요'처럼 사용자가 앱에서 알려 준 것만 기록한다.
import type { ActionCode, HistoryItem } from '../contracts';
import { degrees, nowDate } from '../format';

export type DotKind = 'vent' | 'cool' | 'hot' | 'ok' | 'cold' | 'indoor' | 'other';
export type Group = 'feel' | 'act';
export type Moment = { id: string; at: string; day: string; time: string; kind: DotKind; group: Group; text: string };

const KST = 'Asia/Seoul';
const dayFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: KST, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: KST, hour: '2-digit', minute: '2-digit', hour12: false });
export const dayOf = (iso: string) => dayFmt.format(new Date(iso)); // 'YYYY-MM-DD' (한국 날짜)
export const timeOf = (iso: string) => timeFmt.format(new Date(iso)); // '16:20'

function actionDone(code: ActionCode | null | undefined): { kind: DotKind; text: string } {
  switch (code) {
    case 'VENTILATE': return { kind: 'vent', text: '환기했다고 답했어요.' };
    case 'CLOSE_WINDOW': return { kind: 'other', text: '창문을 닫았다고 답했어요.' };
    case 'BLOCK_HEAT': return { kind: 'other', text: '햇빛을 가렸다고 답했어요.' };
    case 'USE_COOLING': case 'GO_SHELTER': case 'HEAT_WARNING': return { kind: 'cool', text: '냉방했다고 답했어요.' };
    default: return { kind: 'other', text: '안내대로 했다고 답했어요.' };
  }
}

export function toMoments(items: HistoryItem[]): Moment[] {
  const codeByRec = new Map<string, ActionCode | null | undefined>();
  for (const it of items) if (it.type === 'recommendation') codeByRec.set(it.recommendation_id ?? it.id, it.action_code);
  const out: Moment[] = [];
  for (const it of items) {
    const base = { id: it.id, at: it.occurred_at, day: dayOf(it.occurred_at), time: timeOf(it.occurred_at) };
    if (it.type === 'comfort' && it.feeling) {
      const f = { hot: ['hot', '집 안이 더워요라고 답했어요.'], ok: ['ok', '괜찮아요라고 답했어요.'], cold: ['cold', '집 안이 추워요라고 답했어요.'] } as const;
      out.push({ ...base, group: 'feel', kind: f[it.feeling][0], text: f[it.feeling][1] });
    } else if (it.type === 'action' && it.response === 'done') {
      out.push({ ...base, group: 'act', ...actionDone(it.recommendation_id ? codeByRec.get(it.recommendation_id) : null) });
    } else if (it.type === 'action' && it.response === 'difficult') {
      out.push({ ...base, group: 'act', kind: 'other', text: '하기 어렵다고 답했어요.' });
    } else if (it.type === 'action' && it.response === 'later') {
      out.push({ ...base, group: 'act', kind: 'other', text: '나중에 하겠다고 답했어요.' });
    } else if (it.type === 'indoor' && it.temperature_c != null) {
      out.push({ ...base, group: 'act', kind: 'indoor', text: `집 안 온도 ${degrees(it.temperature_c)}를 입력했어요.` });
    }
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)); // 시간 순
}

export function byDay(moments: Moment[]): Map<string, Moment[]> {
  const m = new Map<string, Moment[]>();
  for (const x of moments) m.set(x.day, [...(m.get(x.day) ?? []), x]);
  return m;
}

/** 달력 칸: 앞쪽 빈 칸(요일 맞춤)과 1일~말일. */
export function monthGrid(year: number, month: number): (number | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return [...Array<null>(first).fill(null), ...Array.from({ length: last }, (_, i) => i + 1)];
}
export const keyOf = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const todayKey = (now = nowDate()) => dayFmt.format(now);
