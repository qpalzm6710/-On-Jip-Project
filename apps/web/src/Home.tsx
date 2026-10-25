import { useEffect, useState } from 'react';
import { api, messageOf } from './api';
import type { DemoScenarioList, HomeResponse, MetaOut } from './contracts';
import { EnvironmentValue, time } from './display';
import { Responses } from './Responses';
export function ScenarioPicker({ meta, refresh, onError }: { meta: MetaOut; refresh: () => Promise<void>; onError: (e: unknown) => void }) {
  const enabled = meta.mode === 'demo' && meta.demo_scenarios_enabled;
  const [list, setList] = useState<DemoScenarioList>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() { try { setList(await api<DemoScenarioList>('/api/v1/demo/scenarios')); setError(''); } catch (e) { setError(messageOf(e)); onError(e); } }
  useEffect(() => { if (enabled) void load(); }, [enabled]); // server permission gates both loading and rendering
  if (!enabled) return null;
  return <section><h2>시연 시나리오</h2>{!list && !error && <p>목록을 불러오는 중입니다…</p>}{list && <label>시연할 상황<select disabled={busy} value={list.current ?? ''} onChange={async e => { setBusy(true); setError(''); try { setList(await api<DemoScenarioList>('/api/v1/demo/scenario', 'PUT', { scenario: e.target.value })); await refresh(); } catch (err) { setError(messageOf(err)); onError(err); } finally { setBusy(false); } }}><option value="" disabled>상황을 선택해 주세요</option>{list.items.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>}{list?.items.find(s => s.id === list.current)?.description && <p>{list.items.find(s => s.id === list.current)?.description}</p>}{error && <><p role="alert">{error}</p><button onClick={() => void load()}>시나리오 목록 다시 불러오기</button></>}</section>;
}
export function HomeView({ home, meta, refresh, onError }: { home: HomeResponse; meta: MetaOut; refresh: () => Promise<void>; onError: (e: unknown) => void }) {
  const [temperature, setTemperature] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 10000); return () => clearInterval(timer); }, []);
  const expired = Date.parse(home.recommendation.valid_until) <= now;
  return <>
    <p className="eyebrow">오늘, 우리 집</p><h1>{home.status_sentence}</h1>
    <section className="action-card"><p>지금 할 수 있는 한 가지</p><h2>{home.recommendation.title}</h2><p>{home.recommendation.message}</p><p>유효 시각: {time(home.recommendation.valid_until)}까지</p>{expired && <p role="status">◷ 유효 시간이 지난 안내입니다. 새 안내를 확인해 주세요.</p>}<button onClick={() => void refresh().catch(onError)}>새 안내 확인</button></section>
    <Responses key={home.recommendation.recommendation_id} id={home.recommendation.recommendation_id} initial={home.my_responses} onAuth={onError}/>
    <section><h2>바깥 날씨와 공기</h2><p>측정소: {home.outdoor.station?.station_name ?? '자료 없음'}</p><div className="readings">{Object.values(home.outdoor.values).map(v => <EnvironmentValue key={v.key} value={v}/>)}</div><p>{home.region_context.display_text}</p></section>
    <section><h2>집 안의 상태 (선택)</h2>{home.indoor && <div><p>실내 온도: {home.indoor.temperature_c} ℃</p><p>출처: {home.indoor.source === 'demo' ? '시연 데이터' : home.indoor.source === 'manual' ? '직접 입력' : home.indoor.source}</p><p>관측: {time(home.indoor.observed_at)}</p><p>입력: {time(home.indoor.entered_at)}</p>{home.indoor.quality === 'stale' && <p>◷ 오래된 자료</p>}{home.indoor.quality === 'suspect' && <p>! 확인 필요</p>}</div>}
      <form onSubmit={async e => { e.preventDefault(); if (busy || !temperature.trim()) return; setBusy(true); setError(''); setSaved(false); try { await api('/api/v1/indoor-observations', 'POST', { temperature_c: Number(temperature) }); setTemperature(''); setSaved(true); await refresh(); } catch (err) { onError(err); setError(messageOf(err)); } finally { setBusy(false); } }}><label>온도계로 읽은 온도 (℃)<input type="number" min="-10" max="50" step="0.1" required value={temperature} onChange={e => setTemperature(e.target.value)} disabled={busy}/></label><p>온도계가 없으면 입력하지 않아도 괜찮아요.</p><button disabled={busy || !temperature.trim()}>{busy ? '저장 중…' : error ? '온도 저장 다시 시도' : '온도 저장'}</button>{saved && <p role="status">✓ 온도를 저장했습니다.</p>}{error && <p role="alert">{error}</p>}</form>
    </section>
    <section><h2>알려 드려요</h2>{home.notices.map((n, i) => <p key={`${n.code}-${i}`}>{n.message}</p>)}{home.mode === 'live' && !home.notices.some(n => n.message.includes('폭염·한파 특보 정보는 아직 연결되지 않았습니다')) && <p>폭염·한파 특보 정보는 아직 연결되지 않았습니다</p>}{!home.notices.some(n => n.message.includes('개발용 규칙')) && <p>개발용 규칙</p>}<p>규칙 버전: {home.rule_version}</p></section>
    <ScenarioPicker meta={meta} refresh={refresh} onError={onError}/>
  </>;
}
