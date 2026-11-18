// /report: 전기 절약 리포트. 홈에서 정한 이번 달 목표를 같은 카드로 보여 주고(여기서는 입력하지 않는다), 서버 리포트(D-026·D-028·D-030)를 짧게 보여 준다.
// 실제 입력·추정·서버 연동 필요를 표시로 구분한다. 서버가 아직 주지 않는 값(이번 달 쓴 요금, 이전 기간 비교)은 지어내지 않는다.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, ModePill } from '../components/basics';
import { ReportCard } from '../components/ReportCard';
import type { MetaOut, ReportOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { DataTag, GoalCard, modeOf } from '../onjip/Goal';
import { readLocal } from '../onjip/store';

export function ReportPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const t = oj.goal.report;
  const navigate = useNavigate();
  const [report, setReport] = useState<ReportOut>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [local, setLocal] = useState(readLocal);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setReport(await api<ReportOut>('/api/v1/report')); }
    catch (e) { setError(messageOf(e)); onError(e); }
    finally { setLoading(false); }
  }, [onError]);
  useEffect(() => { void load(); }, []); // 처음 한 번
  const goal = local.savingGoalWon;
  const saving = modeOf(local) === 'saving'; // 쾌적함 우선 모드에서는 전기요금 목표 영역을 보여 주지 않는다
  return <div className="v3-page has-nav">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="page-main">
      <div className="page-title"><h1 className="type-title">{oj.report.title}</h1></div>

      {saving && (goal !== null
        ? <GoalCard goal={goal} month={local.goalMonth} bill={local.lastMonthBillWon} onKeep={setLocal}/>
        : <section className="gl-card"><p className="gl-card__title">{t.none}</p><Link to="/mode" className="btn btn--secondary">{t.setOnHome}</Link></section>)}

      {saving && <section className="gl-card" aria-labelledby="rp-forecast">
        <div className="gl-card__head"><h2 id="rp-forecast" className="gl-card__title">{t.forecastTitle}</h2><DataTag kind="pending"/></div>
        <p className="gl-hint">{t.forecastPending}</p>
      </section>}

      <section className="gl-block" aria-labelledby="rp-habits">
        <h2 id="rp-habits" className="gl-card__title">{t.habitsTitle}</h2>
        {loading && !report && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
        {error && <DataStatus title={oj.report.loadFailed} text={error}><Button variant="secondary" disabled={loading} onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}
        {report && <ReportCard report={report} onEditTariff={() => navigate('/settings?tariff=1')}/>}
      </section>

      <section className="gl-card" aria-labelledby="rp-compare">
        <div className="gl-card__head"><h2 id="rp-compare" className="gl-card__title">{t.compareTitle}</h2><DataTag kind="pending"/></div>
        <p className="gl-hint">{t.comparePending}</p>
      </section>

      <p className="gl-legend" aria-label={t.legend}><DataTag kind="input"/> {t.legendInput} · <DataTag kind="estimate"/> {t.legendEstimate} · <DataTag kind="pending"/> {t.legendPending}</p>
      <Link className="btn btn--secondary" to="/history">{oj.report.toHistory}</Link>
    </main>
    <BottomNav current="report"/>
  </div>;
}
