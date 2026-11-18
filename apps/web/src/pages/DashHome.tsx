// 새 디자인의 홈: 첫 화면에는 꼭 필요한 것만 둔다.
//  알약 머리글 → (폭염일 때만) 한 줄 주의 → 목표 카드(이번 달 목표 + 목표 관리 막대) → 오늘의 냉방 상태 → 숫자 한 줄(바깥·집 안·가장 더울 때) → 아이콘 바로가기.
// 다이얼·시간대별 그래프는 '시간대별' 화면(/hourly)으로 옮겼다. 같은 데이터·규칙을 쓴다(예측이 없으면 숫자를 만들지 않는다).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import type { IconName } from '../components/Icon';
import { PushSheet, usePush } from '../components/PushSheet';
import type { HomeResponse, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { clockShort, degrees } from '../format';
import { outdoorTemp } from '../home-model';
import { oj } from '../onjip/copy';
import { GoalSection } from '../onjip/Goal';
import { heatAlert } from '../onjip/heat';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
import { readLocal } from '../onjip/store';
import { useHome } from '../onjip/useHome';
import { WeatherIcon } from '../onjip/WeatherIcon';
import { HeatSheet } from './OnjipHome';

const SHORTCUTS: { to: string; icon: IconName; label: string }[] = [
  { to: '/info/indoor', icon: 'thermometer', label: '실내 온도' },
  { to: '/info/ventilation', icon: 'window', label: '환기' },
  { to: '/info/cooling', icon: 'fan', label: '냉방' },
  { to: '/hourly', icon: 'clock', label: '시간대별' },
];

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
  const indoor = prediction.kind === 'unavailable' ? null : prediction.points[0]?.tempC ?? null;
  const out = outdoorTemp(home);
  const alert = heatAlert(home);
  const local = readLocal();
  const hotText = hot ? `${clockShort(hot.valid_at)}` : null;

  return <div className="v3-page has-nav dash" data-heat={alert ? 'on' : undefined}>
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main">
      <header className="dash-top">
        <Link to="/settings" className="dash-circle" aria-label={d.menu}><Icon name="sliders" size={20}/></Link>
        <h1 className="dash-top__title">{d.appTitle}</h1>
        {alert ? <button type="button" className="dash-circle dash-circle--dot" aria-label={h.alertTitle} aria-haspopup="dialog" onClick={() => setHeatOpen(true)}><Icon name="bell" size={20}/></button>
          : <Link to="/info/alerts" className="dash-circle" aria-label={d.alerts}><Icon name="bell" size={20}/></Link>}
      </header>
      {error && <DataStatus kind="stale" title={ko.common.serverError} text={error}><Button variant="secondary" disabled={loading} onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}

      {alert && <button type="button" className="dash-alert" onClick={() => setHeatOpen(true)} aria-haspopup="dialog">
        <Icon name="flame" size={22}/><b>{h.alertTitle}</b><Icon name="chevronRight" size={20}/>
      </button>}

      <GoalSection home={home}/>

      <dl className="dash-strip" aria-label={d.outdoor}>
        <Link to="/info/weather" className="dash-strip__item"><dt>{d.outdoorShort}</dt><dd>{out !== null ? degrees(out) : '–'}</dd></Link>
        <Link to="/hourly" className="dash-strip__item"><dt>{d.indoorShort}{prediction.kind === 'sample' && <small> {d.sampleShort}</small>}</dt><dd>{indoor !== null ? degrees(indoor) : d.pendingShort}</dd></Link>
        <Link to="/hourly" className="dash-strip__item"><dt>{d.hottest}</dt><dd>{hotText ?? '–'}</dd></Link>
      </dl>

      <nav className="dash-shortcuts" aria-label={h.menuLabel}>
        {SHORTCUTS.map(s => <Link key={s.to} to={s.to} className="dash-shortcut"><span className="dash-circle"><Icon name={s.icon} size={22}/></span><span>{s.label}</span></Link>)}
      </nav>

      {(local.notify === 'yes' && push.status === 'off') && <button type="button" className="dash-note" onClick={() => setPushOpen(true)} aria-haspopup="dialog"><Icon name="bell" size={18}/><span>{h.pushCard}</span><b>{h.pushCardButton}</b></button>}
      {local.interests === null && <Link to="/interests" className="dash-note"><Icon name="smile" size={18}/><span>{h.personalize}</span><b>{h.personalizeButton}</b></Link>}
    </main>
    {heatOpen && <HeatSheet home={home} hotText={hotText} onClose={() => setHeatOpen(false)}/>}
    {pushOpen && <PushSheet push={push} onClose={() => setPushOpen(false)}/>}
    <BottomNav current="home"/>
  </div>;
}
