// /history: 07 내 기록. 요약 3칸(오늘 기준, 불러온 서버 기록으로 계산) + 칩(전체/응답/체감) + 날짜별 목록.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, ModePill } from '../components/basics';
import { ChipGroup } from '../components/Chip';
import { HistoryList, toEntries } from '../components/HistoryList';
import { PointsCard } from '../components/PointsCard';
import { ReportCard } from '../components/ReportCard';
import type { HistoryItem, HistoryResponse, MetaOut, PointsOut, ReportOut } from '../contracts';
import { ko } from '../copy/ko';
import { daysAgo } from '../format';

type Filter = 'all' | 'responses' | 'comfort';

/** 오늘(Asia/Seoul) 안내 수, 했어요 수, 어려워요 수. 서버가 준 기록에서만 센다. */
export function todayCounts(items: HistoryItem[], now = new Date()) {
  const today = items.filter(i => daysAgo(i.occurred_at, now) === 0);
  return {
    recommendations: today.filter(i => i.type === 'recommendation').length,
    done: today.filter(i => i.type === 'action' && i.response === 'done').length,
    difficult: today.filter(i => i.type === 'action' && i.response === 'difficult').length,
  };
}

export function HistoryPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const navigate = useNavigate();
  const [data, setData] = useState<HistoryResponse>();
  const [report, setReport] = useState<ReportOut>();
  const [points, setPoints] = useState<PointsOut>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  async function load(more = false) {
    setBusy(true); setError('');
    try {
      const next = await api<HistoryResponse>(`/api/v1/history${more && data?.next_cursor ? `?cursor=${encodeURIComponent(data.next_cursor)}` : ''}`);
      setData(old => more && old ? { ...next, items: [...old.items, ...next.items] } : next);
    } catch (e) { onError(e); setError(messageOf(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []); // 처음 한 번
  // 리포트는 기록과 따로 불러온다. 실패해도 기록 목록은 그대로 보여 준다 (D-026).
  useEffect(() => { api<ReportOut>('/api/v1/report').then(setReport).catch(() => setReport(undefined)); }, []);
  // [D-034] 뽀송 캐시도 따로 불러온다. 실패하면 카드만 빠진다.
  useEffect(() => { api<PointsOut>('/api/v1/points').then(setPoints).catch(() => setPoints(undefined)); }, []);
  const entries = data ? toEntries(data.items) : [];
  const shown = filter === 'all' ? entries
    : filter === 'comfort' ? entries.filter(e => e.kind === 'comfort' || (e.kind === 'recommendation' && !!e.feeling))
    : entries.filter(e => e.kind === 'recommendation' || e.kind === 'action');
  const counts = data ? todayCounts(data.items) : null;
  return <div className="v3-page has-nav">
    <ModePill mode={data?.mode ?? meta.mode}/>
    <main id="main" tabIndex={-1} className="page-main">
      <div className="page-title">
        <p className="type-caption text-sub">{ko.history.lead}</p>
        <h1 className="type-title">{ko.history.title}</h1>
      </div>
      {!data && busy && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
      {data && !entries.length && <div className="stack">
        <p className="type-body text-body">{ko.history.empty}</p>
        <Link className="btn btn--primary" to="/home">{ko.history.toHome}</Link>
      </div>}
      {points?.enabled && <PointsCard points={points}/>}
      {report && <ReportCard report={report} onEditTariff={() => navigate('/settings?tariff=1')}/>}
      {counts && entries.length > 0 && <>
        <dl className="summary" aria-label={ko.history.statsLabel}>
          {(['recommendations', 'done', 'difficult'] as const).map(k => <div key={k} className="summary__cell">
            <dt className="type-caption text-sub">{ko.history.stats[k]}</dt>
            <dd className="type-title">{counts[k]}</dd>
          </div>)}
        </dl>
        <ChipGroup label={ko.history.filterLabel} value={filter} onSelect={setFilter}
          options={(['all', 'responses', 'comfort'] as const).map(f => ({ value: f, label: ko.history.filters[f] }))}/>
        {shown.length ? <HistoryList entries={shown}/> : <p className="type-body text-sub">{ko.history.filteredEmpty}</p>}
      </>}
      {error && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" disabled={busy} onClick={() => void load(!!data)}>{ko.common.retry}</Button></DataStatus>}
      {data?.next_cursor && <Button variant="secondary" disabled={busy} onClick={() => void load(true)}>{busy ? ko.common.loading : ko.history.more}</Button>}
    </main>
    <BottomNav current="history"/>
  </div>;
}
