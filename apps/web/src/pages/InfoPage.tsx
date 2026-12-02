// /info/:key: 홈 정보 메뉴의 상세 화면 5가지(실내 온도·환기·냉방·날씨·알림).
// 실제 값(기상청 실황·예보, 서버 판단)과 아직 연결되지 않은 값(예상 실내 온도)을 구분해 보여 준다.
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, IconButton, ModePill } from '../components/basics';
import { PushSheet, usePush } from '../components/PushSheet';
import type { ForecastHourOut, HomeResponse, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { clock, clockShort, degrees } from '../format';
import { headline, indoorTemp, outdoorTemp, usable } from '../home-model';
import { oj } from '../onjip/copy';
import { INFO, isInfoKey, type InfoKey } from '../onjip/info';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
import { relativeLevel } from '../onjip/thermal';
import { readLocal, writeLocal, type NotifyChoice } from '../onjip/store';
import { useHome } from '../onjip/useHome';

export function InfoPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const key = useParams().key;
  const navigate = useNavigate();
  const { home, error, loading, refresh } = useHome(onError);
  if (!isInfoKey(key)) return <Navigate to="/home" replace/>;
  const info = INFO.find(i => i.key === key)!;
  return <div className="v3-page has-nav oj-page">
    <ModePill mode={home?.mode ?? meta.mode}/>
    <header className="setup__head"><IconButton icon="back" label={ko.common.back} onClick={() => navigate('/home')}/></header>
    <main id="main" tabIndex={-1} className="oj-main">
      <div className="page-title"><h1 className="oj-title">{info.title}</h1><p className="oj-lead">{info.desc}</p></div>
      {!home && loading && <p role="status" className="type-body text-sub">{oj.home.loading}</p>}
      {!home && error && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
      {home && <Body k={key} home={home}/>}
    </main>
    <BottomNav current="home"/>
  </div>;
}

function Body({ k, home }: { k: InfoKey; home: HomeResponse }) {
  switch (k) {
    case 'indoor': return <Indoor home={home}/>;
    case 'ventilation': return <Ventilation home={home}/>;
    case 'cooling': return <Cooling home={home}/>;
    case 'weather': return <Weather home={home}/>;
    default: return <Alerts/>;
  }
}

const Rows = ({ rows }: { rows: { time: string; main: string; sub?: string }[] }) => <ul className="oj-rows">
  {rows.map(r => <li key={r.time}><span>{r.time}</span><b>{r.main}</b>{r.sub && <span className="oj-rows__sub">{r.sub}</span>}</li>)}
</ul>;

function Indoor({ home }: { home: HomeResponse }) {
  const t = oj.info.indoor;
  const hours = usableHours(home);
  const pred = activePredictor({ home, hours, mode: home.mode });
  const pts = pred.kind === 'unavailable' ? [] : pred.points;
  const tmin = pts.length ? Math.min(...pts.map(p => p.tempC)) : 0, tmax = pts.length ? Math.max(...pts.map(p => p.tempC)) : 0;
  // 추정 실내 온도는 숫자로 보여 주지 않고 수준(낮음·보통·높음)으로 보여 준다.
  const at = new Map(pts.map(p => [p.validAt, oj.dash.thermal.levels[p.level ?? relativeLevel(p.tempC, tmin, tmax)]!] as const));
  const inn = indoorTemp(home);
  return <>
    {pred.kind === 'unavailable'
      ? <section className="oj-block"><p className="oj-block__title">{t.pending}</p><p className="oj-block__text">{t.pendingText}</p></section>
      : <section className="oj-block"><p className="oj-tag">{oj.home.predSample}</p><p className="oj-block__text">{oj.home.predSampleText}</p></section>}
    {inn !== null && home.indoor && <section className="oj-block"><p className="oj-cap">{t.entered}</p><p className="oj-block__big">{degrees(inn)}</p><p className="oj-block__text">{clock(home.indoor.entered_at) ?? ''}</p></section>}
    {hours.length > 0 && <section className="oj-block"><h2 className="oj-block__title">{pred.kind === 'unavailable' ? t.outdoorTitle : t.hourlyTitle}</h2>
      <Rows rows={hours.map(h => ({ time: clockShort(h.valid_at) ?? '', main: at.has(h.valid_at) ? at.get(h.valid_at)! : degrees(h.temp_c as number), sub: at.has(h.valid_at) ? `${oj.home.outdoorShort} ${degrees(h.temp_c as number)}` : oj.home.outdoorShort }))}/></section>}
    <p className="oj-foot">{oj.home.predNote}</p>
  </>;
}

function Ventilation({ home }: { home: HomeResponse }) {
  const t = oj.info.ventilation;
  const code = home.recommendation.action_code;
  const state = code === 'VENTILATE' ? t.yes : code === 'CLOSE_WINDOW' ? t.no : code === 'HOLD_DATA_MISSING' ? t.hold : t.none;
  const hours = usableHours(home);
  const cool = hours.reduce<ForecastHourOut | null>((b, h) => (b === null || (h.temp_c as number) < (b.temp_c as number) ? h : b), null);
  return <>
    <section className="oj-block oj-block--green"><p className="oj-cap">{t.nowLabel}</p><p className="oj-block__title">{state}</p><p className="oj-block__text">{headline(home).body}</p></section>
    {cool && <section className="oj-block"><p className="oj-cap">{t.coolLabel}</p><p className="oj-block__big">{clockShort(cool.valid_at)}<small> {degrees(cool.temp_c as number)}</small></p></section>}
    <p className="oj-foot">{t.note}</p>
  </>;
}

function Cooling({ home }: { home: HomeResponse }) {
  const t = oj.info.cooling;
  const code = home.recommendation.action_code;
  const state = code === 'USE_COOLING' || code === 'GO_SHELTER' ? t.yes : code === 'HOLD_DATA_MISSING' ? t.hold : t.no;
  const hot = hottestHour(usableHours(home));
  return <>
    <section className={`oj-block ${code === 'USE_COOLING' || code === 'GO_SHELTER' ? 'oj-block--warm' : 'oj-block--green'}`}><p className="oj-cap">{t.nowLabel}</p><p className="oj-block__title">{state}</p><p className="oj-block__text">{headline(home).body}</p></section>
    {hot && <section className="oj-block"><p className="oj-cap">{t.hotLabel}</p><p className="oj-block__big">{clockShort(hot.valid_at)}<small> {degrees(hot.temp_c as number)}</small></p></section>}
    <p className="oj-foot">{t.note}</p>
  </>;
}

function Weather({ home }: { home: HomeResponse }) {
  const t = oj.info.weather;
  const out = outdoorTemp(home);
  const hum = home.outdoor.values.humidity_pct;
  const hours = usableHours(home);
  return <>
    <section className="oj-block oj-block--green oj-two">
      <div><p className="oj-cap">{t.temp}</p><p className="oj-block__big">{out !== null ? degrees(out) : ko.common.missing}</p></div>
      <div><p className="oj-cap">{t.humidity}</p><p className="oj-block__big">{usable(hum) ? `${Math.round(hum.value)}%` : ko.common.missing}</p></div>
    </section>
    {hours.length > 0 && <section className="oj-block"><h2 className="oj-block__title">{t.forecast}</h2>
      <Rows rows={hours.map(h => ({ time: clockShort(h.valid_at) ?? '', main: degrees(h.temp_c as number), sub: typeof h.humidity_pct === 'number' ? `습도 ${Math.round(h.humidity_pct)}%` : undefined }))}/></section>}
    <p className="oj-foot">{t.source}</p>
    <p className="oj-foot">{t.noAlert}</p>
  </>;
}

function Alerts() {
  const t = oj.info.alerts;
  const push = usePush();
  const [open, setOpen] = useState(false);
  const [notify, setNotify] = useState<NotifyChoice | null>(() => readLocal().notify);
  const choose = (n: NotifyChoice) => { writeLocal({ notify: n, notifyAt: new Date().toISOString() }); setNotify(n); };
  return <>
    <section className="oj-block"><h2 className="oj-block__title">{t.kindsTitle}</h2>
      <ul className="oj-bullets">{oj.notify.examples.map(e => <li key={e.title}><b>{e.title}</b><span className="oj-bullets__t">{e.text}</span></li>)}</ul>
      <p className="oj-foot">{t.kindsNote}</p></section>
    <section className="oj-block oj-block--green"><p className="oj-cap">{t.wantLabel}</p>
      <div className="oj-seg" role="group" aria-label={t.wantLabel}>
        <button type="button" aria-pressed={notify === 'yes'} onClick={() => choose('yes')}>{t.want}</button>
        <button type="button" aria-pressed={notify === 'no'} onClick={() => choose('no')}>{t.dontWant}</button>
      </div>
      <p className="oj-block__text">{ko.push.statusLine[push.status]}</p>
      {notify === 'yes' && push.status !== 'unavailable' && <Button onClick={() => setOpen(true)}>{t.open}</Button>}
    </section>
    {open && <PushSheet push={push} onClose={() => setOpen(false)}/>}
  </>;
}
