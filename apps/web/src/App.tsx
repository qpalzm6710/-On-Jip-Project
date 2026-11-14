import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, authRequired, messageOf, mockEnabled } from './api';
import { Button, DataStatus } from './components/basics';
import type { MetaOut } from './contracts';
import { ko } from './copy/ko';
import { AdminPage } from './pages/AdminPage';
import { BenefitsPage } from './pages/BenefitsPage';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { SettingsPage } from './pages/SettingsPage';
import { SetupPage } from './pages/SetupPage';
import { StartPage } from './pages/StartPage';

export function App() {
  const [meta, setMeta] = useState<MetaOut>();
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  async function loadMeta() { try { setMeta(await api<MetaOut>('/api/v1/meta')); setError(''); } catch (e) { setError(messageOf(e)); } }
  useEffect(() => { void loadMeta(); }, []);
  useEffect(() => { document.getElementById('main')?.focus({ preventScroll: true }); document.documentElement.scrollTop = 0; }, [location.pathname]);
  function onError(e: unknown) { if (authRequired(e)) navigate('/start', { replace: true, state: { expired: true } }); }

  const admin = location.pathname.startsWith('/admin');
  const body = error ? <main id="main" tabIndex={-1} className="v3-page">
      <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void loadMeta()}>{ko.common.retry}</Button></DataStatus>
    </main>
    : !meta ? <main id="main" tabIndex={-1} className="v3-page"><p role="status" className="type-body text-sub">{ko.common.loading}</p></main>
    : <Routes>
      <Route path="/" element={<Navigate to="/home" replace/>}/>
      <Route path="/start" element={<StartPage meta={meta}/>}/>
      <Route path="/setup" element={<SetupPage key={location.search} meta={meta} onError={onError}/>}/>
      <Route path="/home/*" element={<HomePage meta={meta} onError={onError}/>}/>
      <Route path="/settings" element={<SettingsPage meta={meta} onError={onError}/>}/>
      <Route path="/history" element={<HistoryPage meta={meta} onError={onError}/>}/>
      <Route path="/benefits" element={<BenefitsPage meta={meta} onError={onError}/>}/>
      <Route path="/admin" element={<AdminPage meta={meta}/>}/>
      <Route path="*" element={<Navigate to="/start" replace/>}/>
    </Routes>;
  return <>
    <a className="skip-link" href="#main">{ko.skipLink}</a>
    {mockEnabled && <p className="type-caption mock-banner">모의 API (개발 전용)</p>}
    {admin ? body : <div className="resident"><div className="resident__column">{body}</div></div>}
  </>;
}
