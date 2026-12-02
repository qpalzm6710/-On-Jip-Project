// 숨숨이 꾸미기의 저장 상태(이 기기에만 저장). 출석한 날·가진 소품·소품을 쓸 상황·활동 횟수.
// 가진 소품은 연속 출석이 끊겨도 지우지 않는다(owned 는 늘기만 한다). 서버에는 아직 이 기능이 없어 보내지 않는다.
// 소품을 하나하나 끼우지 않는다: 상황(평상시·환기·폭염·비)이 되면 가진 소품이 저절로 나오고, use 는 '기본 상황'을 사용자가 바꾼 것만 적어 둔다.
import { ITEMS, SITUATIONS, WIRED_ACTIVITIES, itemKey, type ActivityKey, type Cond, type Item, type Situation, type Slot } from './items';

export type ClosetState = {
  days: string[]; // 출석한 날 'YYYY-MM-DD'(오름차순, 중복 없음)
  owned: string[]; // 가진 소품 'slot:id'
  told: string[]; // 보상 안내를 이미 보여 준 소품
  use: Record<string, Situation[]>; // 소품 → 쓸 상황(바꾼 것만. 없으면 소품의 기본 상황)
  activity: Partial<Record<ActivityKey, number>>;
};
const KEY = 'sumsum.closet.v2';
const OLD_KEY = 'sumsum.closet.v1'; // 액세서리 방식이던 이전 저장. 출석한 날만 가져오고 소품은 새 보상표로 다시 계산한다.
export const CHANGED = 'sumsum-closet-changed';
const fresh = (): ClosetState => ({ days: [], owned: [], told: [], use: {}, activity: {} });
let memory: ClosetState = fresh();

const known = new Set(ITEMS.map(itemKey));
const SIT = new Set<string>(SITUATIONS.map(s => s.id));
/** 저장된 값에서 지금 보상표에 없는 소품·상황을 걸러 낸다(보상표가 바뀌어도 화면이 깨지지 않게). 예전의 '끼운 소품'(equipped)은 가져오지 않는다. */
function clean(p: Partial<ClosetState>): ClosetState {
  const use: Record<string, Situation[]> = {};
  for (const [k, v] of Object.entries(p.use ?? {})) if (known.has(k) && Array.isArray(v)) use[k] = v.filter((x): x is Situation => SIT.has(x));
  return { days: [...new Set(p.days ?? [])].sort(), owned: [...new Set((p.owned ?? []).filter(k => known.has(k)))], told: (p.told ?? []).filter(k => known.has(k)), use, activity: p.activity ?? {} };
}

export function readCloset(): ClosetState {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) memory = clean(JSON.parse(raw) as Partial<ClosetState>);
    else {
      const old = window.localStorage.getItem(OLD_KEY);
      if (old) { // 이전 저장에서 출석한 날만 옮기고, 그동안 채운 조건의 소품을 새 보상표대로 열어 준다
        const days = (JSON.parse(old) as Partial<ClosetState>).days ?? [];
        const s = clean({ days });
        const today = days[days.length - 1] ?? dayKey(new Date());
        memory = { ...s, owned: ITEMS.filter(i => condMet(i.cond, s, today)).map(itemKey) };
        window.localStorage.setItem(KEY, JSON.stringify(memory));
      }
    }
  } catch { /* 저장소를 못 읽으면 메모리 값 */ }
  return memory;
}
function write(next: ClosetState): ClosetState {
  memory = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 메모리 값만 유지 */ }
  try { window.dispatchEvent(new Event(CHANGED)); } catch { /* 무시 */ }
  return next;
}
export const resetCloset = () => { memory = fresh(); try { window.localStorage.removeItem(KEY); window.localStorage.removeItem(OLD_KEY); window.dispatchEvent(new Event(CHANGED)); } catch { /* 무시 */ } };

export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toNum = (k: string) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 86400000;
const fromNum = (n: number) => { const d = new Date(n * 86400000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; };

/** 지금 이어지는 연속 출석(가장 최근 출석이 오늘이나 어제일 때만 센다)과, 지금까지의 가장 긴 연속. */
export function streaks(days: string[], today: string): { current: number; longest: number } {
  const ns = [...new Set(days.map(toNum))].sort((a, b) => a - b);
  let longest = 0, run = 0, prev = -1e9;
  for (const n of ns) { run = n === prev + 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = n; }
  const last = ns[ns.length - 1];
  const current = last !== undefined && last >= toNum(today) - 1 ? run : 0;
  return { current, longest };
}

export function condMet(c: Cond, s: Pick<ClosetState, 'days' | 'activity'>, today: string): boolean {
  if (c.type === 'streak') return streaks(s.days, today).longest >= c.n;
  if (c.type === 'total') return new Set(s.days).size >= c.n;
  return WIRED_ACTIVITIES.includes(c.key) && (s.activity[c.key] ?? 0) >= c.n;
}

/** 오늘 출석을 기록하고, 새로 조건을 채운 소품을 가진 것으로 넣는다. 새 소품 목록을 함께 돌려준다. */
/** 숨숨이 꾸미기(소품·선물·꾸미기 화면)를 보여 줄지. 지금은 꺼 두었다(VITE_CLOSET=on 으로 켠다). 출석 기록과 받은 소품은 그대로 저장되어, 켜면 이어서 쓴다. */
export const closetOn = (): boolean => import.meta.env.VITE_CLOSET === 'on';

export function checkIn(today: string = dayKey(new Date())): { state: ClosetState; fresh: Item[] } {
  const s = readCloset();
  const days = s.days.includes(today) ? s.days : [...s.days, today].sort();
  return grant({ ...s, days }, today);
}
function grant(s: ClosetState, today: string): { state: ClosetState; fresh: Item[] } {
  const have = new Set(s.owned);
  const fresh = ITEMS.filter(i => !have.has(itemKey(i)) && condMet(i.cond, s, today));
  const state = write({ ...s, owned: [...s.owned, ...fresh.map(itemKey)] });
  return { state, fresh };
}
export function bumpActivity(key: ActivityKey, today: string = dayKey(new Date())) {
  const s = readCloset();
  return grant({ ...s, activity: { ...s.activity, [key]: (s.activity[key] ?? 0) + 1 } }, today);
}

export const isOwned = (s: ClosetState, i: Pick<Item, 'slot' | 'id'>) => s.owned.includes(itemKey(i));
/** 아직 보상 안내를 보여 주지 않은, 가진 소품 */
export const untold = (s: ClosetState) => !closetOn() ? [] : ITEMS.filter(i => isOwned(s, i) && !s.told.includes(itemKey(i)));
export function markTold(items: Item[]) { const s = readCloset(); return write({ ...s, told: [...new Set([...s.told, ...items.map(itemKey)])] }); }

/** 이 소품을 쓰는 상황: 사용자가 바꿨으면 그것, 아니면 소품의 기본 상황 */
export const usedIn = (s: ClosetState, i: Item): Situation[] => s.use[itemKey(i)] ?? i.when;
/** 한 상황에서 보여 줄 소품(자리 → 소품 id). 가진 소품만 나오고, 같은 자리에 둘이 겹치면 먼저 받은 것이 나온다. */
export function propsFor(s: ClosetState, sit: Situation): Partial<Record<Slot, string>> {
  const out: Partial<Record<Slot, string>> = {};
  if (!closetOn()) return out;
  for (const i of ITEMS) if (isOwned(s, i) && usedIn(s, i).includes(sit) && !out[i.slot]) out[i.slot] = i.id;
  return out;
}
/** 가진 소품을 한 상황에서 쓸지 정한다. 못 가진 소품은 거절하고, 같은 자리의 다른 소품이 그 상황에 이미 있으면 그쪽을 뺀다(소품이 겹치지 않게). */
export function setUse(item: Item, sit: Situation, on: boolean): ClosetState {
  const s = readCloset();
  if (!isOwned(s, item)) return s;
  const use = { ...s.use };
  const cur = usedIn(s, item);
  use[itemKey(item)] = on ? [...new Set([...cur, sit])] : cur.filter(x => x !== sit);
  if (on) for (const o of ITEMS) if (o !== item && o.slot === item.slot && usedIn(s, o).includes(sit)) use[itemKey(o)] = usedIn(s, o).filter(x => x !== sit);
  return write({ ...s, use });
}
/** 상황별 설정을 모두 기본값으로 되돌린다 */
export const resetUse = () => write({ ...readCloset(), use: {} });

/** 미리보기 전용: 출석을 하루 더한 것처럼 만든다(가장 최근 출석 다음 날). 실제 앱 화면에는 이 버튼이 없다. */
export function debugAddDay() {
  const s = readCloset();
  const last = s.days[s.days.length - 1];
  const next = last ? fromNum(toNum(last) + 1) : dayKey(new Date());
  return grant({ ...s, days: [...s.days, next] }, next);
}
