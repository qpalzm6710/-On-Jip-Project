// 07 내 기록. 평평한 기록(추천·응답·체감·입력)을 추천 단위로 묶고 날짜별로 나눈다.
// 줄: 44px 동그라미 아이콘 + 제목 + 시각·이유(Caption) + 오른쪽 배지(했어요 / 어려워요 / 나중에). 체감은 배지 없음.
import type { ActionCode, ActionResponse, HistoryItem } from '../contracts';
import { ko } from '../copy/ko';
import { clock, dayKey, daysAgo, degrees, monthDay, nowDate } from '../format';
import { Badge } from './basics';
import { Icon, type IconName } from './Icon';

export type Entry = {
  id: string; at: string; title: string; summary: string;
  kind: 'recommendation' | 'comfort' | 'indoor' | 'action';
  actionCode?: ActionCode | null; response?: ActionResponse | null; reason?: string | null; feeling?: string | null; recommendationId?: string | null;
};

export function toEntries(items: HistoryItem[]): Entry[] {
  const recs = new Map<string, { item: HistoryItem; action?: HistoryItem; comfort?: HistoryItem }>();
  const loose: Entry[] = [];
  for (const it of items) if (it.type === 'recommendation') recs.set(it.recommendation_id ?? it.id, { item: it });
  // 기록은 최신순이다. 같은 추천의 응답은 가장 최근 것만 쓴다.
  for (const it of items) {
    if (it.type === 'recommendation') continue;
    const group = it.recommendation_id ? recs.get(it.recommendation_id) : undefined;
    if (group && it.type === 'action') { group.action ??= it; continue; }
    if (group && it.type === 'comfort') { group.comfort ??= it; continue; }
    const base = { id: it.id, at: it.occurred_at, recommendationId: it.recommendation_id ?? null };
    if (it.type === 'comfort' && it.feeling) loose.push({ ...base, kind: 'comfort', title: ko.history.comfortOnly, summary: ko.feelings[it.feeling], feeling: ko.feelings[it.feeling] });
    else if (it.type === 'indoor' && it.temperature_c != null) loose.push({ ...base, kind: 'indoor', title: ko.history.indoorEntry, summary: degrees(it.temperature_c) });
    else if (it.type === 'action' && it.response) loose.push({ ...base, kind: 'action', title: ko.responses[it.response], summary: '', response: it.response, reason: it.reason ? ko.sheet.reasons[it.reason] : null });
  }
  const grouped: Entry[] = [...recs.values()].map(({ item, action, comfort }) => {
    const parts: string[] = [];
    if (action?.response === 'done') parts.push(ko.history.done);
    if (action?.response === 'later') parts.push(ko.history.later);
    if (action?.response === 'difficult') parts.push(ko.history.difficult(action.reason ? ko.sheet.reasons[action.reason] : null));
    if (comfort?.feeling) parts.push(ko.history.feeling(ko.feelings[comfort.feeling]));
    return {
      id: item.id, at: item.occurred_at, kind: 'recommendation', recommendationId: item.recommendation_id ?? item.id,
      title: item.action_code ? ko.history.recTitle[item.action_code] : item.title ?? '', summary: parts.join(' ') || ko.history.noResponse,
      actionCode: item.action_code, response: action?.response ?? null,
      reason: action?.response === 'difficult' && action.reason ? ko.sheet.reasons[action.reason] : null,
      feeling: comfort?.feeling ? ko.feelings[comfort.feeling] : null,
    };
  });
  return [...grouped, ...loose].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function iconOf(e: Entry): IconName {
  if (e.kind === 'comfort') return 'smile';
  if (e.kind === 'indoor') return 'thermometer';
  switch (e.actionCode) {
    case 'VENTILATE': case 'CLOSE_WINDOW': case 'HOLD_DATA_MISSING': return 'window';
    case 'USE_COOLING': return 'fan';
    case 'USE_HEATING': return 'flame';
    default: return e.kind === 'action' ? 'list' : 'house';
  }
}

/** Figma 07: 안내는 안내 제목 그대로, 체감은 "체감: 더워요" */
function titleOf(e: Entry): string {
  if (e.kind === 'comfort' && e.feeling) return ko.history.comfortTitle(e.feeling);
  if (e.kind === 'recommendation' && e.actionCode) return ko.actionTitle[e.actionCode];
  return e.title;
}

function caption(e: Entry): string {
  const parts = [clock(e.at)];
  if (e.reason) parts.push(ko.history.reason(e.reason));
  if (e.kind === 'recommendation' && e.feeling) parts.push(ko.history.comfortTitle(e.feeling));
  if (e.kind === 'indoor') parts.push(e.summary);
  if (e.kind === 'recommendation' && !e.response && !e.feeling) parts.push(ko.history.noResponse);
  return parts.filter(Boolean).join(' · ');
}

export function HistoryRows({ entries }: { entries: Entry[] }) {
  return <ol className="history-rows">{entries.map(e => <li key={e.id} className="history-row">
    <span className="history-row__icon"><Icon name={iconOf(e)} size={20}/></span>
    <span className="history-row__body">
      <span className="type-body-medium">{titleOf(e)}</span>
      <span className="type-caption text-sub">{caption(e)}</span>
    </span>
    {e.response && <Badge kind={e.response}>{ko.history.badge[e.response]}</Badge>}
  </li>)}</ol>;
}

export function HistoryList({ entries, now = nowDate() }: { entries: Entry[]; now?: Date }) {
  const days: { key: string; label: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const key = dayKey(e.at);
    let day = days.find(d => d.key === key);
    if (!day) {
      const ago = daysAgo(e.at, now);
      day = { key, label: ago === 0 ? ko.history.today : ago === 1 ? ko.history.yesterday : monthDay(e.at), items: [] };
      days.push(day);
    }
    day.items.push(e);
  }
  return <>{days.map(d => <section key={d.key} className="history-day" aria-labelledby={`day-${d.key}`}>
    <h2 id={`day-${d.key}`} className="type-body-medium text-sub">{d.label}</h2>
    <HistoryRows entries={d.items}/>
  </section>)}</>;
}
