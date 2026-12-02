// /feedback (따뜻한 미니멀) '체감' 탭: 알림에서 답한 체감 응답이 자동으로 쌓이는 곳. 알림을 놓친 경우에는 맨 위 '지금 체감 남기기'로 바로 남길 수 있다.
//  위에서부터: 이번 주 요약 → 최근 체감 기록(날짜별 타임라인) → 월별 달력(응답 있는 날에 점) → 시간대별 나의 체감 패턴.
//  값은 서버 기록(/api/v1/history)의 체감 응답만 쓴다. 기록이 없으면 예시나 그래프를 만들지 않고 안내만 보여 준다.
//  알림이 앱 안에서 열리는 경우(/feedback?from=push, 알림 버튼을 지원하지 않는 기기)에는 기존의 간단한 응답 화면(FeedbackOX)을 먼저 보여 준다.
import { useMemo, useState } from 'react';
import { useHome } from '../onjip/useHome';
import { useOnline, useResponses } from '../useResponses';
import { useSearchParams } from 'react-router-dom';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import { FeelFace } from '../components/FeelFace';
import { BottomNav } from '../components/BottomNav';
import type { ComfortFeeling, HomeResponse, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { daysAgo } from '../format';
import { oj } from '../onjip/copy';
import { answersOf, countOf, FEELINGS, groupByDay, patternOf, PART_HOURS, PART_LABEL, PARTS, STALE_DAYS, weekKeys, type Answer, type Feeling } from '../onjip/feel';
import { keyOf, monthGrid, toMoments, todayKey } from '../onjip/record';
import { useHistory } from '../onjip/useHistory';
import { FeedbackOX } from './FeedbackOX';

const WEEKDAY_LONG = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long' });
const longDay = (key: string) => WEEKDAY_LONG.format(new Date(`${key}T12:00:00+09:00`));
const RECENT_DAYS = 5;
/** 시간대 막대 색(스타일 시트 없이도 보이게 직접 지정). 더워요 = 차분한 주황, 좋아요 = 세이지, 추워요 = 차분한 블루. */
const BAR_COLOR: Record<Feeling, string> = { hot: '#d98259', ok: '#a9bf92', cold: '#5f84a0' };

export function FeedbackTab({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const [params] = useSearchParams();
  if (params.get('from') === 'push') return <FeedbackOX meta={meta} onError={onError}/>;
  return <TabView meta={meta} onError={onError}/>;
}

function Tag({ f }: { f: Feeling }) {
  return <span className="ft-tag" data-f={f}><FeelFace f={f as ComfortFeeling} size={16}/>{oj.feelTab.tab[f]}</span>;
}

/** 알림을 놓쳤을 때 여기서 바로 남긴다. 같은 안내에는 같은 응답이 한 번만 집계된다(useResponses). */
function FeelNow({ home, onError, onSaved }: { home: HomeResponse; onError: (e: unknown) => void; onSaved: () => void }) {
  const t = oj.feelTab, o = oj.feedback.options;
  const online = useOnline();
  const res = useResponses(home.recommendation.recommendation_id, home.my_responses, onError, onSaved);
  const chosen = res.saved.comfort ?? null, st = res.status.comfort;
  return <section className="wm-sec wm-sec--first" aria-labelledby="ft-now">
    <h2 id="ft-now" className="wm-sec__title">{t.nowTitle}</h2>
    <p className="wm-note">{t.nowLead}</p>
    <div className="ft-now" role="group" aria-label={t.nowTitle}>
      {FEELINGS.map(f => <button key={f} type="button" className="ft-now__btn" data-f={f} aria-pressed={chosen === f} disabled={res.busy || !online} onClick={() => void res.comfort(f as ComfortFeeling)}>
        <FeelFace f={f as ComfortFeeling} size={36}/><span>{o[f].label}</span>
      </button>)}
    </div>
    {st.saved && <p role="status" className="wm-note">{t.nowSaved(o[st.saved as ComfortFeeling].label)}</p>}
    {st.error && <p role="alert" className="wm-state">{t.nowFailed} <button type="button" className="wm-link" onClick={() => void res.retry('comfort')}>{ko.common.retry}</button></p>}
  </section>;
}

function TabView({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const t = oj.feelTab;
  const today = todayKey();
  const [ty, tm] = today.split('-').map(Number) as [number, number];
  const [ym, setYm] = useState({ y: ty, m: tm });
  const [sel, setSel] = useState(today);
  const [shown, setShown] = useState(RECENT_DAYS);
  const { items, next, busy, error, load } = useHistory(onError, true);
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  const { home } = useHome(onError);

  const answers = useMemo(() => answersOf(toMoments(items ?? [])), [items]);
  const groups = useMemo(() => groupByDay(answers), [answers]);
  const byDay = useMemo(() => new Map(groups.map(g => [g.day, g.items])), [groups]);
  const week = useMemo(() => { const keys = new Set(weekKeys(today)); return countOf(answers.filter(a => keys.has(a.day))); }, [answers, today]);
  const pattern = useMemo(() => patternOf(answers), [answers]);
  const latest = groups[0]?.items[0];
  const staleDays = latest ? daysAgo(latest.at) : 0;
  const cells = monthGrid(ym.y, ym.m);
  const selected: Answer[] = [...(byDay.get(sel) ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const go = (d: number) => setYm(({ y, m }) => { const n = new Date(Date.UTC(y, m - 1 + d, 1)); return { y: n.getUTCFullYear(), m: n.getUTCMonth() + 1 }; });
  const empty = !!items && answers.length === 0 && !next;

  return <div className="v3-page has-nav warm">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      <header className="wm-top"><h1 className="wm-title">{t.title}</h1><span className="wm-date">{t.lead}</span></header>

      {home && <FeelNow key={home.recommendation.recommendation_id} home={home} onError={onError} onSaved={() => void load(null)}/>}

      {error && <DataStatus kind={!online ? 'offline' : items ? 'stale' : 'missing'} title={t.loadFailed} text={online ? error : t.offline}><Button variant="secondary" disabled={busy} onClick={() => void load(null)}>{ko.common.retry}</Button></DataStatus>}
      {!items && !error && <p role="status" className="wm-loading">{t.loading}</p>}
      {empty && !error && <p className="wm-state">{t.empty}</p>}

      {items && !empty && <>
        <section className={`wm-sec${home ? '' : ' wm-sec--first'}`} aria-labelledby="ft-week">
          <h2 id="ft-week" className="wm-sec__title">{t.week}</h2>
          {week.total === 0 ? <p className="wm-note">{t.weekNone}</p> : <>
            <p className="ft-total">{t.weekTotal(week.total)}</p>
            <ul className="ft-counts">{FEELINGS.map(f => <li key={f}><Tag f={f}/><b>{week[f]}<small>회</small></b></li>)}</ul>
          </>}
          {staleDays >= STALE_DAYS && <p className="wm-state">{t.stale(staleDays)}</p>}
        </section>

        <section className="wm-sec" aria-labelledby="ft-recent">
          <h2 id="ft-recent" className="wm-sec__title">{t.recent}</h2>
          {groups.slice(0, shown).map(g => <div key={g.day} className="ft-day">
            <p className="ft-day__head"><span>{longDay(g.day)}</span><small>{t.dayCount(g.items.length)}</small></p>
            <ol className="ft-tl">{g.items.map(a => <li key={a.id}><time>{a.time}</time><span className="ft-tl__main"><Tag f={a.feeling}/><small>{t.question}</small></span></li>)}</ol>
          </div>)}
          {(groups.length > shown || next) && <Button variant="secondary" disabled={busy} onClick={() => groups.length > shown ? setShown(shown + RECENT_DAYS) : next && void load(next)}>{t.more}</Button>}
        </section>
      </>}

      {items && <section className="wm-sec" aria-labelledby="ft-cal">
        <h2 id="ft-cal" className="wm-sec__title">{t.cal}</h2>
        <div className="wm-month">
          <button type="button" className="wm-icon" aria-label={oj.record.prev} onClick={() => go(-1)}><Icon name="back" size={18}/></button>
          <h3 className="wm-month__title">{ym.y}. {String(ym.m).padStart(2, '0')}</h3>
          <button type="button" className="wm-icon" aria-label={oj.record.next} onClick={() => go(1)}><Icon name="back" size={18} className="wm-flip"/></button>
        </div>
        <div className="wm-cal" role="group" aria-label={`${ym.y}년 ${ym.m}월 ${oj.record.calLabel}`}>
          {oj.record.weekdays.map(d => <span key={d} className="wm-cal__wd" aria-hidden="true">{d}</span>)}
          {cells.map((d, i) => {
            if (d === null) return <span key={`b${i}`} aria-hidden="true"/>;
            const key = keyOf(ym.y, ym.m, d), list = byDay.get(key) ?? [];
            const kinds = FEELINGS.filter(f => list.some(a => a.feeling === f));
            return <button key={key} type="button" className={`wm-cal__day${key === sel ? ' is-sel' : ''}${key === today ? ' is-today' : ''}`} aria-pressed={key === sel}
              aria-label={`${ym.m}월 ${d}일${kinds.length ? `, ${kinds.map(f => t.tab[f]).join('·')} 응답 ${list.length}회` : ''}`} onClick={() => setSel(key)}>
              <span>{d}</span><span className="wm-dots ft-dots" aria-hidden="true">{kinds.map(f => <i key={f} data-f={f}/>)}</span>
            </button>;
          })}
        </div>
        <p className="wm-note">{t.calNote}</p>
        <div className="ft-day" aria-live="polite">
          <p className="ft-day__head"><span>{longDay(sel)}</span></p>
          {selected.length === 0 ? <p className="wm-note">{t.dayNone}</p>
            : <ol className="ft-tl">{selected.map(a => <li key={a.id}><time>{a.time}</time><span className="ft-tl__main"><Tag f={a.feeling}/></span></li>)}</ol>}
        </div>
      </section>}

      {items && !empty && <section className="wm-sec" aria-labelledby="ft-pat">
        <h2 id="ft-pat" className="wm-sec__title">{t.pattern}</h2>
        {pattern.kind === 'need' ? <><p className="wm-find wm-find--wait">{t.patternNeed}</p><p className="wm-note">{t.patternHave(pattern.have, pattern.need)}</p></> : <>
          {pattern.trend && <p className="wm-find">{pattern.trend}</p>}
          <ul className="ft-bars" aria-label={t.pattern}>
            {PARTS.map(p => { const c = pattern.byPart[p]; const max = Math.max(1, ...PARTS.map(x => pattern.byPart[x].total)); return <li key={p}>
              <span className="ft-bars__l">{PART_LABEL[p]}<small>{PART_HOURS[p]}</small></span>
              <span className="ft-bars__t" aria-hidden="true"><span className="ft-bars__all" style={{ width: `${(c.total / max) * 100}%` }}>{FEELINGS.map(f => c[f] > 0 && <i key={f} data-f={f} style={{ flexGrow: c[f], background: BAR_COLOR[f], display: 'block', height: 10, minWidth: 3 }}/>)}</span></span>
              <span className="ft-bars__v">{c.total === 0 ? '–' : t.share(c.total, Math.round((c.total / pattern.total) * 100))}</span>
              <span className="sr-only">{FEELINGS.map(f => `${t.tab[f]} ${c[f]}회`).join(', ')}</span>
            </li>; })}
          </ul>
          <p className="wm-note">{t.patternBasis(pattern.total)}</p>
        </>}
      </section>}

      <p className="wm-note">{t.foot}</p>
    </main>
    <BottomNav current="feedback"/>
  </div>;
}
