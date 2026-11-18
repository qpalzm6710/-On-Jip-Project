// /report: 전기 절약 리포트 탭. 서버 GET /api/v1/report(D-026·D-028·D-030)를 그대로 보여 준다.
// 금액·전력량은 거주자가 남긴 응답과 한전 요금 가정(또는 우리 집 입력값)에 기반한 어림값이며, 근거는 ReportCard가 밝힌다.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, ModePill } from '../components/basics';
import { ReportCard } from '../components/ReportCard';
import type { MetaOut, ReportOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { SavingGoal } from '../onjip/SavingGoal';
import { readLocal } from '../onjip/store';

export function ReportPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const navigate = useNavigate();
  const [report, setReport] = useState<ReportOut>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setReport(await api<ReportOut>('/api/v1/report')); }
    catch (e) { setError(messageOf(e)); onError(e); }
    finally { setLoading(false); }
  }, [onError]);
  useEffect(() => { void load(); }, []); // 처음 한 번
  return <div className="v3-page has-nav">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="page-main">
      <div className="page-title"><h1 className="type-title">{oj.report.title}</h1><p className="type-body text-sub">{oj.report.lead}</p></div>
      {loading && !report && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
      {error && <DataStatus title={oj.report.loadFailed} text={error}><Button variant="secondary" disabled={loading} onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}
      {readLocal().useMode === 'saving' && <SavingGoal report={report} goal={readLocal().savingGoalWon} failed={!!error}/>}
      {report && <ReportCard report={report} onEditTariff={() => navigate('/settings?tariff=1')}/>}
      <Link className="btn btn--secondary" to="/history">{oj.report.toHistory}</Link>
    </main>
    <BottomNav current="report"/>
  </div>;
}
