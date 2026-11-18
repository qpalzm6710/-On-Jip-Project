// 새 디자인(대시보드)의 홈. 같은 데이터·규칙(예측이 없으면 숫자를 만들지 않음)을 카드와 알약 모양으로 보여 준다.
//  맨 위 알약 머리글 → 바깥 날씨 카드(남색) → 예상 실내 온도 다이얼 + 바깥·집 안 비교 + 지금 할 일 → 정보 알약 타일 → 나머지 정보 줄.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import { PushSheet, usePush } from '../components/PushSheet';
import type { HomeResponse, MetaOut, ReportOut } from '../contracts';
import { ko } from '../copy/ko';
import { clockShort, degrees } from '../format';
import { headline, outdoorTemp, usable } from '../home-model';
import { oj } from '../onjip/copy';
import { CompareBar, Dial } from '../onjip/DashParts';
import { heatAlert } from '../onjip/heat';
import { splitInfo } from '../onjip/info';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
import { SavingGoal } from '../onjip/SavingGoal';
import { readLocal } from '../onjip/store';
import { useHome } from '../onjip/useHome';
import { WeatherIcon } from '../onjip/WeatherIcon';
import { HeatSheet } from './OnjipHome';

export function DashHome({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const { home, error, loading, refresh } = useHome(onError);
  if (!home) return <div className="v3-page has-nav dash">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main">
      {loading ? <div className="dash-loading"><WeatherIcon kind="cloud" size={120}/><p role="status" className="type-body text-sub">{oj.home.loading}</p></div>
        : <DataStatus title={ko.common.serverError} text={error || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main>
    <BottomNav current="home"/>
  </div>;
  return <DashView home={home} error={error} loading={loading} refresh={refresh}/>;
}

function DashView({ home, error, loading, refresh }: { home: HomeResponse; error: string; loading: boolean; refresh: () => Promise<void> }) {
  const d = oj.dash, h = oj.home;
  const push = usePush();
  const [pushOpen, setPushOpen] = useState(false);
  const [heatOpen, setHeatOpen] = useState(false);
  const hours = usableHours(home);
  const hot = hottestHour(hours);
  const prediction = activePredictor({ home, hours, mode: home.mode });
  const points = prediction.kind === 'unavailable' ? [] : prediction.points;
  const indoor = points[0]?.tempC ?? null;
  const temps = points.map(p => p.tempC);
  const min = temps.length ? Math.min(...temps) : null, max = temps.length ? Math.max(...temps) : null;
  const out = outdoorTemp(home);
  const hum = home.outdoor.values.humidity_pct, wind = home.outdoor.values.wind_ms, pty = home.outdoor.values.pty;
  const raining = usable(pty) && pty.value > 0;
  const { title } = headline(home);
  const alert = heatAlert(home);
  const local = readLocal();
  const { picked, rest } = splitInfo(local.interests);
  const saving = local.useMode === 'saving';
  const [report, setReport] = useState<ReportOut>();
  const [reportFailed, setReportFailed] = useState(false);
  useEffect(() => { if (saving) api<ReportOut>('/api/v1/report').then(setReport, () => setReportFailed(true)); }, [saving]);
  const hotText = hot ? `${clockShort(hot.valid_at)}` : null;

  return <div className="v3-page has-nav dash">
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main">
      <header className="dash-top">
        <Link to="/settings" className="dash-circle" aria-label={d.menu}><Icon name="sliders" size={20}/></Link>
        <h1 className="dash-top__title">{d.appTitle}</h1>
        {alert ? <button type="button" className="dash-circle dash-circle--dot" aria-label={oj.home.alertTitle} aria-haspopup="dialog" onClick={() => setHeatOpen(true)}><Icon name="bell" size={20}/></button>
          : <Link to="/settings" className="dash-circle" aria-label={d.alerts}><Icon name="bell" size={20}/></Link>}
      </header>
      {error && <DataStatus kind="stale" title={ko.common.serverError} text={error}><Button variant="secondary" disabled={loading} onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}

      {alert && <button type="button" className="dash-alert" onClick={() => setHeatOpen(true)} aria-haspopup="dialog">
        <Icon name="flame" size={26}/><span><b>{h.alertTitle}</b><span>{h.alertText}</span></span><Icon name="chevronRight" size={22}/>
      </button>}

      <section className="dash-navy" aria-label={d.outdoor}>
        <div className="dash-navy__row">
          <WeatherIcon kind={raining ? 'rain' : 'part'} size={76}/>
          <div><p className="dash-navy__name">{d.outdoor}</p><p className="dash-navy__sub">{home.outdoor.station?.station_name ?? ''}</p></div>
          <p className="dash-navy__temp">{out !== null ? degrees(out).replace('°', '') : '–'}{out !== null && <small>°</small>}</p>
        </div>
        <dl className="dash-navy__stats">
          <div><dt>{d.humidity}</dt><dd>{usable(hum) ? `${Math.round(hum.value)}%` : ko.common.missing}</dd></div>
          <div><dt>{d.wind}</dt><dd>{usable(wind) ? `${wind.value}m/s` : ko.common.missing}</dd></div>
          <div><dt>{d.hottest}</dt><dd>{hotText ?? h.hottestMissing}</dd></div>
        </dl>
      </section>

      <section className="dash-card" aria-labelledby="dash-dial">
        <div className="dash-card__head"><h2 id="dash-dial">{d.dialTitle}</h2>{prediction.kind === 'sample' && <span className="dash-tag">{d.sample}</span>}</div>
        <Dial value={indoor} min={min} max={max} hint={indoor !== null ? (prediction.kind === 'sample' ? d.sample : '') : d.pendingSub}/>
        {indoor === null && <p className="dash-card__pending">{d.pending}</p>}
        {indoor !== null && out !== null && <CompareBar outdoor={out} indoor={indoor}/>}
        {!alert && <p className="dash-ans"><Icon name="window" size={18}/>{title}</p>}
        <Link to="/hourly" className="dash-card__link">{d.hourly}<Icon name="chevronRight" size={16}/></Link>
      </section>

      {saving && <SavingGoal report={report} goal={local.savingGoalWon} failed={reportFailed}/>}

      <div className="dash-pills">
        {picked.slice(0, 2).map((i, k) => <Link key={i.key} to={`/info/${i.key}`} className={`dash-pill dash-pill--${k === 0 ? 'dark' : 'tan'}`}><b>{i.title}</b><span>{i.desc}</span></Link>)}
      </div>

      {local.notify === 'yes' && push.status === 'off' && <button type="button" className="dash-note" onClick={() => setPushOpen(true)} aria-haspopup="dialog"><Icon name="bell" size={20}/><span>{h.pushCard}</span><b>{h.pushCardButton}</b></button>}
      {local.interests === null && <Link to="/interests" className="dash-note"><Icon name="smile" size={20}/><span>{h.personalize}<br/><small>{h.personalizeText}</small></span><b>{h.personalizeButton}</b></Link>}

      <ul className="dash-rows" aria-label={h.moreLabel}>
        {[...picked.slice(2), ...rest].map(i => <li key={i.key}><Link to={`/info/${i.key}`} className="dash-row"><span className="dash-circle"><Icon name={i.icon} size={22}/></span><span className="dash-row__t"><b>{i.title}</b><span>{i.desc}</span></span><em>{d.detail}</em></Link></li>)}
      </ul>
    </main>
    {heatOpen && <HeatSheet home={home} hotText={hotText} onClose={() => setHeatOpen(false)}/>}
    {pushOpen && <PushSheet push={push} onClose={() => setPushOpen(false)}/>}
    <BottomNav current="home"/>
  </div>;
}
