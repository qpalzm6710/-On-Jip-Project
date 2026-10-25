import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, authRequired, messageOf, mockEnabled } from './api';
import type { AdminSummary, HistoryResponse, HomeResponse, MetaOut } from './contracts';
import { actions, feelings, reasons, time } from './display';
import { HomeView } from './Home';
import { Setup } from './Setup';
function Home({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const [home, setHome] = useState<HomeResponse>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function refresh() { setBusy(true); try { setHome(await api<HomeResponse>('/api/v1/home')); setError(''); } catch (e) { setError(messageOf(e)); onError(e); throw e; } finally { setBusy(false); } }
  useEffect(() => { void refresh().catch(() => {}); }, []);
  return <>{busy && <p role="status">새 안내를 불러오는 중입니다…</p>}{error && <div role="alert"><p>{error}</p>{home && <p>이전 안내가 남아 있습니다. 최신 안내를 확인하지 못했습니다.</p>}<button disabled={busy} onClick={() => void refresh().catch(() => {})}>안내 다시 불러오기</button></div>}{home && <HomeView home={home} meta={meta} refresh={refresh} onError={onError}/>}</>;
}
function History({ onError }: { onError: (e: unknown) => void }) {
  const [data, setData] = useState<HistoryResponse>(); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function load(more = false) { setBusy(true); setError(''); try { const next = await api<HistoryResponse>(`/api/v1/history${more && data?.next_cursor ? `?cursor=${encodeURIComponent(data.next_cursor)}` : ''}`); setData(old => more && old ? { ...next, items: [...old.items, ...next.items] } : next); } catch (e) { onError(e); setError(messageOf(e)); } finally { setBusy(false); } }
  useEffect(() => { void load(); }, []);
  return <><h1>내 기록</h1><p>최근 기록부터 보여 드려요. 시각은 한국 시각입니다.</p>{data?.items.length === 0 && <p>아직 저장한 기록이 없습니다.</p>}<ol className="history">{data?.items.map(item => <li key={`${item.type}:${item.id}`}><p>{time(item.occurred_at)}</p><h2>{({ recommendation: '받은 안내', action: '실행 응답', comfort: '체감 응답', indoor: '직접 입력' })[item.type]}</h2>{item.title && <p>{item.title}</p>}{item.response && <p>{actions[item.response]}</p>}{item.reason && <p>{reasons[item.reason]}</p>}{item.feeling && <p>{feelings[item.feeling]}</p>}{item.temperature_c != null && <p>입력한 온도: {item.temperature_c} ℃</p>}</li>)}</ol>{busy && <p role="status">기록을 불러오는 중…</p>}{error && <p role="alert">{error}</p>}{error && <button disabled={busy} onClick={() => void load(!!data)}>기록 다시 불러오기</button>}{data?.next_cursor && <button disabled={busy} onClick={() => void load(true)}>이전 기록 더 보기</button>}</>;
}
function Admin() {
  const [data, setData] = useState<AdminSummary>(); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function summary() { try { setData(await api<AdminSummary>('/api/v1/admin/summary')); setError(''); } catch (e) { if (authRequired(e)) setData(undefined); else setError(messageOf(e)); } }
  useEffect(() => { void summary(); }, []);
  return <><h1>담당자 요약</h1>{data ? <><p>{data.mode === 'demo' ? '시연 데이터' : '실제 자료'} 집계 · {time(data.generated_at)}</p><dl className="summary">{Object.entries({ '가구 수': data.household_count, '안내 수': data.recommendation_count, '실행 응답 수': data.action_count, '하기 어려워요 건수': data.difficult_count, '체감 응답 수': data.comfort_count }).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}건</dd></div>)}</dl><h2>실행 응답별</h2>{Object.entries(data.action_by_response).map(([k, v]) => <p key={k}>{actions[k as keyof typeof actions]}: {v}건</p>)}<h2>체감 응답별</h2>{Object.entries(data.comfort_by_feeling).map(([k, v]) => <p key={k}>{feelings[k as keyof typeof feelings]}: {v}건</p>)}<button disabled={busy} onClick={async () => { setBusy(true); await summary(); setBusy(false); }}>요약 새로고침</button></> : <form onSubmit={async e => { e.preventDefault(); if (busy) return; setBusy(true); setError(''); try { await api('/api/v1/admin/session', 'POST', { password }); setPassword(''); await summary(); } catch (err) { setError(messageOf(err)); } finally { setBusy(false); } }}><label>담당자 비밀번호<input type="password" autoComplete="current-password" required value={password} disabled={busy} onChange={e => setPassword(e.target.value)}/></label><button disabled={busy || !password}>{busy ? '확인 중…' : '요약 보기'}</button></form>}{error && <p role="alert">{error}</p>}</>;
}
export function App() {
  const [meta, setMeta] = useState<MetaOut>(); const [error, setError] = useState(''); const navigate = useNavigate(); const location = useLocation();
  async function loadMeta() { try { setMeta(await api<MetaOut>('/api/v1/meta')); setError(''); } catch (e) { setError(messageOf(e)); } }
  useEffect(() => { void loadMeta(); }, []);
  useEffect(() => { document.getElementById('main')?.focus(); }, [location.pathname]);
  function onError(e: unknown) { if (authRequired(e)) navigate('/start', { replace: true, state: { expired: true } }); }
  return <><a className="skip" href="#main">본문으로 바로 가기</a><header><Link className="brand" to="/start">온집<span>우리 집 생활 안내</span></Link>{meta && <p className="mode">{meta.mode === 'demo' ? '시연 데이터' : '실제 자료 · 개발용 규칙'}</p>}<nav aria-label="주요 메뉴"><NavLink to="/home">오늘 안내</NavLink><NavLink to="/history">내 기록</NavLink><NavLink to="/setup?edit=1">우리 집 정보</NavLink><NavLink to="/admin">담당자</NavLink></nav></header><main id="main" tabIndex={-1}>{mockEnabled && <p className="mock-banner">모의 화면입니다. 실제 날씨가 아니며 새로고침하면 모의 기록이 사라집니다.</p>}{error ? <><p role="alert">{error}</p><button onClick={() => void loadMeta()}>서비스 정보 다시 불러오기</button></> : !meta ? <p role="status">서비스를 준비하고 있어요…</p> : <Routes><Route path="/start" element={<><p className="eyebrow">집에서 보내는 시간을 조금 더 편하게</p><h1>지금 우리 집에 필요한<br/>한 가지를 알려 드려요.</h1><p>바깥 날씨와 공기를 참고해, 창문을 열거나 냉난방을 살펴볼 수 있도록 도와드려요.</p><p>이 안내는 개발용 규칙을 사용합니다.</p>{location.state?.expired && <p role="status">이용 정보가 만료되었습니다. 다시 시작해 주세요.</p>}<Link className="button primary" to="/setup">처음 시작하기</Link><Link className="button" to="/home">이어서 이용하기</Link></>}/><Route path="/setup" element={<Setup key={location.search} onError={onError}/>}/><Route path="/home" element={<Home meta={meta} onError={onError}/>}/><Route path="/history" element={<History onError={onError}/>}/><Route path="/admin" element={<Admin/>}/><Route path="*" element={<Navigate to="/start" replace/>}/></Routes>}</main><footer>온집 · 한국 시각 기준 (Asia/Seoul)</footer></>;
}
