// /admin: 09 담당자 현황 + Figma에 없는 비밀번호 입력 화면(09의 톤)
import { Logo } from '../components/Logo';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, authRequired, messageOf } from '../api';
import { AdminStatStrip, AdminTable, type AdminRow } from '../components/Admin';
import { AdminCodes } from '../components/AdminCodes';
import { Button, DataStatus } from '../components/basics';
import type { AdminRecentRecords, AdminSummary, DifficultReason, LivingCardCode, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { clock, dateTime } from '../format';

export function AdminPage({ meta }: { meta: MetaOut }) {
  const [data, setData] = useState<AdminSummary>();
  const [state, setState] = useState<'loading' | 'login' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  async function summary() {
    try { setData(await api<AdminSummary>('/api/v1/admin/summary')); setState('ready'); setError(''); }
    catch (e) { if (authRequired(e)) setState('login'); else { setError(messageOf(e)); setState('error'); } }
  }
  useEffect(() => { void summary(); }, []); // 처음 한 번
  const mode = data?.mode ?? meta.mode;
  return <div className="admin">
    <header className="admin-header">
      <p className="admin-brand type-heading"><Logo size="md"/></p>
      <p className="type-label text-sub">{ko.admin.role}</p>
      <p className={`mode-chip mode-chip--${mode} type-label`}>{ko.notice[mode].label}</p>
      <span className="admin-header__spacer"/>
      <Link className="type-label" to="/start">{ko.admin.exit}</Link>
    </header>
    <main id="main" tabIndex={-1} className="admin-main">
      {state === 'loading' && <p role="status" className="text-sub">{ko.common.loading}</p>}
      {state === 'error' && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void summary()}>{ko.common.retry}</Button></DataStatus>}
      {state === 'login' && <Login onDone={() => void summary()}/>}
      {state === 'ready' && data && <Summary data={data} onRefresh={summary}/>}
    </main>
  </div>;
}

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !password) return;
    setBusy(true); setError('');
    try { await api('/api/v1/admin/session', 'POST', { password }); setPassword(''); onDone(); }
    catch (err) { setError(messageOf(err)); }
    finally { setBusy(false); }
  }
  return <form className="panel admin-login" onSubmit={e => void submit(e)}>
    <h1 className="type-title">{ko.admin.loginTitle}</h1>
    <p className="type-caption text-sub">{ko.admin.loginLead}</p>
    <label htmlFor={id} className="type-label text-sub">{ko.admin.password}</label>
    <div className="field"><input id={id} type="password" autoComplete="current-password" required value={password} disabled={busy} onChange={e => setPassword(e.target.value)}/></div>
    {error && <p role="alert" className="status-error">{error}</p>}
    <Button type="submit" disabled={busy || !password}>{busy ? ko.admin.loggingIn : ko.admin.login}</Button>
  </form>;
}

function Summary({ data, onRefresh }: { data: AdminSummary; onRefresh: () => Promise<void> }) {
  const n = (k: string, m: Record<string, number>) => m[k] ?? 0;
  const t = data.today, a = t.action_by_response, c = t.comfort_by_feeling;
  const [records, setRecords] = useState<AdminRecentRecords>();
  const [onlyDifficult, setOnlyDifficult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load(only: boolean) {
    setBusy(true); setError('');
    try { setRecords(await api<AdminRecentRecords>(`/api/v1/admin/recent-records?limit=20${only ? '&only_difficult=true' : ''}`)); }
    catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(onlyDifficult); }, [onlyDifficult, data.generated_at]); // 필터·새로 고침마다
  const reasons = (Object.entries(t.difficult_by_reason) as [DifficultReason, number][]).filter(([, v]) => v > 0);
  const living = (Object.entries(t.living_done_by_card) as [LivingCardCode, number][]).filter(([, v]) => v > 0);
  const dongs = t.households_by_dong.map(d => d.label);
  const rows: AdminRow[] = (records?.items ?? []).map(r => ({
    household: r.household,
    dong: r.dong_label,
    last: r.action_code ? ko.admin.lastAction[r.action_code] : null,
    response: r.response ? ko.responses[r.response] : null,
    difficult: r.response === 'difficult',
    reason: r.reason ? ko.sheet.reasons[r.reason] : null,
    feeling: r.feeling ? ko.feelings[r.feeling] : null,
    at: clock(r.occurred_at) ?? '',
  }));
  return <>
    <div className="admin-title">
      <div>
        <h1 className="type-title">{ko.admin.title}</h1>
        <p className="type-caption text-sub">{ko.admin.lead}</p>
      </div>
      <p className="type-caption text-sub">{ko.admin.asOf(dateTime(data.generated_at) ?? '', dongs.length ? ko.admin.dongsJoin(dongs) : null)}</p>
    </div>
    {/* [QA D2] 숫자는 오늘(Asia/Seoul 자정부터). 누적은 아래 Caption에만 */}
    <AdminStatStrip stats={[
      { label: ko.admin.statHouseholds, value: t.household_count, detail: [t.households_by_dong.map(d => ko.admin.dongCount(d.label, d.count)).join(', '), ko.admin.cumulative(data.household_count)].filter(Boolean) },
      { label: ko.admin.statResponses, value: t.action_count, detail: [ko.admin.responsesDetail(n('done', a), n('difficult', a), n('later', a)), ko.admin.comfortDetail(n('hot', c), n('ok', c), n('cold', c)), ko.admin.recommendations(t.recommendation_count), ko.admin.cumulative(data.action_count)] },
      { label: ko.admin.statDifficult, value: t.difficult_count, detail: [reasons.length ? reasons.map(([k, v]) => ko.admin.reasonCount(ko.admin.reasonShort[k], v)).join(', ') : ko.admin.noReasonYet, ko.admin.cumulative(data.difficult_count)], caution: t.difficult_count > 0 },
      // [D-043] 생활 카드 '했어요' (카드별 하루 한 번)
      { label: ko.admin.statLiving, value: t.living_done_count, detail: [living.length ? living.map(([k, v]) => ko.admin.livingCount(ko.admin.livingShort[k], v)).join(', ') : ko.admin.noLivingYet, ko.admin.cumulative(data.living_done_count)] },
    ]}/>
    {error && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void load(onlyDifficult)}>{ko.common.retry}</Button></DataStatus>}
    <AdminTable rows={rows} onlyDifficult={onlyDifficult} onFilter={setOnlyDifficult} busy={busy}/>
    <p className="type-caption text-sub">{ko.admin.footnote}</p>
    <AdminCodes/>
    <div><Button variant="secondary" style={{ width: 'auto' }} onClick={() => void onRefresh()}>{ko.admin.refresh}</Button></div>
  </>;
}
