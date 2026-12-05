import { setServerDemoNow } from './format';
import { useEffect, useState } from 'react';
import { ClosetPage } from './onjip/closet/ClosetPage';
import { closetOn } from './onjip/closet/store';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, authRequired, messageOf, mockEnabled } from './api';
import { Button, DataStatus } from './components/basics';
import type { MetaOut } from './contracts';
import { ko } from './copy/ko';
import { AdminPage } from './pages/AdminPage';
import { BenefitsPage } from './pages/BenefitsPage';
import { HistoryPage } from './pages/HistoryPage';
import { OutfitPage } from './pages/OutfitPage';
import { HomePage } from './pages/HomePage';
import { FeedbackPage } from './pages/FeedbackPage';
import { OnjipHome } from './pages/OnjipHome';
import { DashHome } from './pages/DashHome';
import { WarmHome } from './pages/WarmHome';
import { GuidePage } from './pages/GuidePage';
import { FeedbackTab } from './pages/FeedbackTab';
import { GoalResetPage } from './pages/GoalResetPage';
import { needsMonthlyReset } from './onjip/monthly';
import { ReportWarm } from './pages/ReportWarm';
import { HourlyPage } from './pages/HourlyPage';
import { WeatherDefs } from './onjip/WeatherIcon';
import { WeatherFx } from './onjip/WeatherFx';
import { isWarmFamily, setTheme, useTheme } from './onjip/theme';
import { hasConsent, readLocal } from './onjip/store';
import { ReportPage } from './pages/ReportPage';
import { InfoPage } from './pages/InfoPage';
import { ModePage } from './pages/ModePage';
import { NotifyPrefsPage } from './pages/NotifyPrefsPage';
import { InterestsPage } from './pages/InterestsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SetupPage } from './pages/SetupPage';
import { StartPage } from './pages/StartPage';
import { SpotlightTour } from './onjip/tour/SpotlightTour';

export function App() {
  const [meta, setMeta] = useState<MetaOut>();
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const theme = useTheme();
  const location = useLocation();
  async function loadMeta() { try { const m = await api<MetaOut>('/api/v1/meta'); setServerDemoNow(m.demo_now); setMeta(m); setError(''); } catch (e) { setError(messageOf(e)); } }
  useEffect(() => { void loadMeta(); }, []);
  useEffect(() => { document.getElementById('main')?.focus({ preventScroll: true }); document.documentElement.scrollTop = 0; }, [location.pathname]);
  function onError(e: unknown) { if (authRequired(e)) navigate('/start', { replace: true, state: { expired: true } }); }

  const admin = location.pathname.startsWith('/admin');
  // 개인정보 동의 전에는 시작 화면 밖의 어떤 화면도 열지 않는다(주소를 직접 입력하거나 세션이 이미 있어도 동의부터 거친다).
  // D-072: 동의서 version 이 바뀌었으면(이 기기에 남은 동의가 옛 version) 시작 화면에서 서버 기록과 맞춰 보고 다시 받는다.
  const staleConsent = !!meta?.consent_version && readLocal().consentVersion !== meta.consent_version;
  const needsConsent = !admin && !location.pathname.startsWith('/start') && (!hasConsent() || staleConsent);
  const body = error ? <main id="main" tabIndex={-1} className="v3-page">
      <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void loadMeta()}>{ko.common.retry}</Button></DataStatus>
    </main>
    : !meta ? <main id="main" tabIndex={-1} className="v3-page"><p role="status" className="type-body text-sub">{ko.common.loading}</p></main>
    : needsConsent ? <Navigate to="/start" replace/>
    : <Routes>
      <Route path="/" element={<Navigate to="/home" replace/>}/>
      <Route path="/start" element={<StartPage meta={meta}/>}/>
      <Route path="/setup" element={<SetupPage key={location.search} meta={meta} onError={onError}/>}/>
      {/* 새 달이 시작되면(비용 절감 모드이고 지난 달 목표가 있을 때) 홈보다 먼저 이번 달 목표를 다시 정하게 한다. 이미 정했거나 '나중에'를 고른 달에는 보내지 않는다. */}
      <Route path="/home" element={needsMonthlyReset() ? <Navigate to="/goal-reset" replace/> : isWarmFamily(theme) ? <WarmHome meta={meta} onError={onError}/> : theme === 'dash' ? <DashHome meta={meta} onError={onError}/> : <OnjipHome meta={meta} onError={onError}/>}/>
      <Route path="/goal-reset" element={<GoalResetPage meta={meta}/>}/>
      <Route path="/dash" element={<ThemeEntry theme="dash"/>}/>
      <Route path="/warm" element={<ThemeEntry theme="warm"/>}/>
      <Route path="/mono" element={<ThemeEntry theme="mono"/>}/>
      <Route path="/closet" element={closetOn() ? <ClosetPage meta={meta}/> : <Navigate to="/home" replace/>}/>
      <Route path="/guide" element={<GuidePage/>}/>
      {/* 기록 탭은 체감 탭에 합쳤다. 예전 주소로 들어와도 체감 탭으로 보낸다. */}
      <Route path="/record" element={<Navigate to="/feedback" replace/>}/>
      <Route path="/hourly" element={<HourlyPage meta={meta} onError={onError}/>}/>
      <Route path="/outfit" element={<OutfitPage meta={meta} onError={onError}/>}/>
      <Route path="/info/:key" element={<InfoPage meta={meta} onError={onError}/>}/>
      <Route path="/mode" element={<ModePage meta={meta}/>}/>
      <Route path="/interests" element={<InterestsPage meta={meta}/>}/>
      <Route path="/report" element={isWarmFamily(theme) ? <ReportWarm meta={meta} onError={onError}/> : <ReportPage meta={meta} onError={onError}/>}/>
      <Route path="/feedback" element={isWarmFamily(theme) ? <FeedbackTab meta={meta} onError={onError}/> : <FeedbackPage meta={meta} onError={onError}/>}/>
      <Route path="/home/*" element={<HomePage meta={meta} onError={onError}/>}/>
      <Route path="/settings" element={<SettingsPage meta={meta} onError={onError}/>}/>
      <Route path="/notifications" element={<NotifyPrefsPage meta={meta} onError={onError}/>}/>
      <Route path="/history" element={<HistoryPage meta={meta} onError={onError}/>}/>
      <Route path="/benefits" element={<BenefitsPage meta={meta} onError={onError}/>}/>
      <Route path="/admin" element={<AdminPage meta={meta}/>}/>
      <Route path="*" element={<Navigate to="/start" replace/>}/>
    </Routes>;
  return <>
    <WeatherDefs/>
    <WeatherFx/>
    <a className="skip-link" href="#main">{ko.skipLink}</a>
    {mockEnabled && <p className="type-caption mock-banner">모의 API (개발 전용)</p>}
    {!admin && meta && !needsConsent && <SpotlightTour/>}
    {admin ? body : <div className="resident"><div className="resident__column">{body}</div></div>}
  </>;
}

/** /dash, /warm 으로 들어오면 그 디자인으로 바꾸고 홈으로 간다(주소만으로 미리 볼 수 있게). */
function ThemeEntry({ theme }: { theme: 'dash' | 'warm' | 'mono' }) {
  useEffect(() => { setTheme(theme); }, [theme]);
  return <Navigate to="/home" replace/>;
}
