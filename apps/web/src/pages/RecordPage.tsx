// /record: 기록. 달 단위 달력에서 내가 남긴 순간에만 점이 찍히고, 날짜를 누르면 그날의 순간이 시간·점·짧은 문장으로 이어진다.
// 값은 서버 기록(/api/v1/history)에서만 온다. 기록이 없는 날을 채우거나 평균·비교를 만들지 않는다. 점은 기록된 순간만 뜻한다.
import { useMemo, useState } from 'react';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import type { MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { byDay, keyOf, monthGrid, toMoments, todayKey, type Moment } from '../onjip/record';
import { useHistory } from '../onjip/useHistory';

const WEEKDAY_LONG = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long' });
const longDay = (key: string) => WEEKDAY_LONG.format(new Date(`${key}T12:00:00+09:00`));

export function RecordPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const r = oj.record;
  const today = todayKey();
  const [ty, tm] = today.split('-').map(Number) as [number, number];
  const [ym, setYm] = useState({ y: ty, m: tm });
  const [sel, setSel] = useState(today);
  const { items, next, busy, error, load } = useHistory(onError);

  const moments = useMemo(() => toMoments(items ?? []), [items]);
  const days = useMemo(() => byDay(moments), [moments]);
  const cells = monthGrid(ym.y, ym.m);
  const list: Moment[] = days.get(sel) ?? [];
  const feelN = list.filter(m => m.group === 'feel').length, actN = list.length - feelN;
  const go = (d: number) => setYm(({ y, m }) => { const n = new Date(Date.UTC(y, m - 1 + d, 1)); return { y: n.getUTCFullYear(), m: n.getUTCMonth() + 1 }; });
  const jumpToday = () => { setYm({ y: ty, m: tm }); setSel(today); };

  return <div className="v3-page has-nav warm">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      <header className="wm-top">
        <h1 className="wm-title">{r.title}</h1>
        <button type="button" className="wm-link" onClick={jumpToday}>{r.today}</button>
      </header>

      {error && <DataStatus kind={items ? 'stale' : 'missing'} title={r.loadFailed} text={error}><Button variant="secondary" disabled={busy} onClick={() => void load(null)}>{ko.common.retry}</Button></DataStatus>}
      {!items && !error && <p role="status" className="wm-loading">{r.loading}</p>}

      <div className="wm-month">
        <button type="button" className="wm-icon" aria-label={r.prev} onClick={() => go(-1)}><Icon name="back" size={18}/></button>
        <h2 className="wm-month__title">{ym.y}. {String(ym.m).padStart(2, '0')}</h2>
        <button type="button" className="wm-icon" aria-label={r.next} onClick={() => go(1)}><Icon name="back" size={18} className="wm-flip"/></button>
      </div>

      <div className="wm-cal" role="group" aria-label={`${ym.y}년 ${ym.m}월 ${r.calLabel}`}>
        {r.weekdays.map(d => <span key={d} className="wm-cal__wd" aria-hidden="true">{d}</span>)}
        {cells.map((d, i) => {
          if (d === null) return <span key={`b${i}`} aria-hidden="true"/>;
          const key = keyOf(ym.y, ym.m, d), ms = days.get(key) ?? [];
          return <button key={key} type="button" className={`wm-cal__day${key === sel ? ' is-sel' : ''}${key === today ? ' is-today' : ''}`} aria-pressed={key === sel}
            aria-label={`${ym.m}월 ${d}일${ms.length ? `, ${r.count(ms.length)}` : ''}`} onClick={() => setSel(key)}>
            <span>{d}</span>
            <span className="wm-dots" aria-hidden="true">{ms.some(m => m.group === 'feel') && <i data-g="feel"/>}{ms.some(m => m.group === 'act') && <i data-g="act"/>}</span>
          </button>;
        })}
      </div>

      <p className="wm-legend" aria-hidden="true"><i data-g="feel"/>{r.feel} <i data-g="act"/>{r.act}</p>

      {items && <section className="wm-day" aria-labelledby="wm-day-h" aria-live="polite">
        <h2 id="wm-day-h" className="wm-day__title">{longDay(sel)}</h2>
        {list.length === 0 ? <p className="wm-note">{moments.length === 0 && !next ? r.emptyAll : r.empty}</p>
          : <>
            <dl className="wm-sum"><div><dt>{r.sumFeel}</dt><dd>{feelN}</dd></div><div><dt>{r.sumAct}</dt><dd>{actN}</dd></div></dl>
            <ol className="wm-tl">{list.map(m => <li key={m.id}><time>{m.time}</time><i data-g={m.group} aria-hidden="true"/><p><small>{m.group === 'feel' ? r.feel : r.act}</small>{m.text}</p></li>)}</ol>
          </>}
        {next && <Button variant="secondary" disabled={busy} onClick={() => void load(next)}>{busy ? ko.common.loading : r.more}</Button>}
        <p className="wm-note wm-note--foot">{r.noteOnly}</p>
      </section>}
    </main>
    <BottomNav current="record"/>
  </div>;
}
