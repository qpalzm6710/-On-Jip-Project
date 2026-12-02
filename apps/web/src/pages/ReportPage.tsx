// /report: 전기 절약 리포트. 두 가지를 나눠 보여 준다.
//  전기요금: 내가 정한 이번 달 목표(홈에서 정함), 지난달 요금(적었을 때만), 우리 집 값으로 계산된 추정 절감(있을 때만)
//  냉방 행동: 환기 실천·냉방 안내 실천·체감 응답 횟수와, 응답으로 알 수 있는 달라진 점
// 실제 기록이 있는 값만 보여 준다. 정확한 절약 금액을 낼 수 없으면 금액을 만들지 않고 행동 변화 중심으로 보여 준다.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import { ownHouseWon } from '../components/ReportCard';
import type { HouseholdOut, MetaOut, ReportOut, TariffPlanOut } from '../contracts';
import { ko } from '../copy/ko';
import { oc } from '../onjip/connect-copy';
import { oj } from '../onjip/copy';
import { hasPlan, PlanLines } from '../onjip/Plan';
import { DataTag, modeOf, thisMonth, won } from '../onjip/Goal';
import { readLocal } from '../onjip/store';

export function ReportPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const t = oj.goal.report;
  const navigate = useNavigate();
  const [report, setReport] = useState<ReportOut>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [plan, setPlan] = useState<TariffPlanOut>();
  const [coolingPowerW, setCoolingPowerW] = useState<number | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    // 목표 환산은 리포트와 따로 받는다. 실패해도 리포트는 그대로 보여 준다.
    api<TariffPlanOut>('/api/v1/tariff/plan').then(setPlan, () => setPlan(undefined));
    api<HouseholdOut>('/api/v1/households/current').then(h => setCoolingPowerW(h.cooling_power_w ?? null), () => setCoolingPowerW(null)); // 에어컨 기준 표시용
    try { setReport(await api<ReportOut>('/api/v1/report')); }
    catch (e) { setError(messageOf(e)); onError(e); }
    finally { setLoading(false); }
  }, [onError]);
  useEffect(() => { void load(); }, []); // 처음 한 번
  const local = readLocal();
  const goal = local.savingGoalWon, bill = local.lastMonthBillWon;
  const saving = modeOf(local) === 'saving'; // 쾌적함 우선 모드에서는 전기요금 영역을 보여 주지 않는다
  const own = report ? ownHouseWon(report) : null;
  const counts = report ? [
    { key: 'ventilation', n: report.ventilation_done_count ?? 0 },
    { key: 'protective', n: report.protective_done_count ?? 0 },
    { key: 'comfort', n: report.comfort_total ?? 0 },
  ] : [];
  const hotToOk = report?.hot_to_ok_count ?? 0;
  const okRate = report?.comfort_ok_rate != null && (report.comfort_total ?? 0) > 0 ? Math.round(report.comfort_ok_rate * 100) : null;
  const hasRecord = counts.some(c => c.n > 0);
  return <div className="v3-page has-nav">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="page-main">
      <header className="dash-top">
        <button type="button" className="dash-circle" aria-label={ko.common.back} onClick={() => navigate(-1)}><Icon name="back" size={20}/></button>
        <h1 className="dash-top__title">{oj.report.title}</h1><span className="dash-circle dash-circle--ghost" aria-hidden="true"/>
      </header>

      {saving && <section className="rp-card" aria-labelledby="rp-money">
        <h2 id="rp-money">{t.moneyTitle}</h2>
        {goal !== null ? <>
          <p className="rp-cap">{t.goalCaption} <DataTag kind="input"/></p>
          <p className="rp-goal">{won(goal)}{local.goalMonth && local.goalMonth !== thisMonth() && <small className="gl-muted"> ({local.goalMonth})</small>}</p>
          {bill !== null && <p className="rp-line">{t.billLine(won(bill))} <DataTag kind="input"/></p>}
          {own !== null && <p className="rp-line">{t.estimateWon(won(own))} <DataTag kind="estimate"/></p>}
          <div className="rp-line">
            <Link to="/mode" className="gl-link">{oj.goal.change}</Link>
            {report && own === null && <button type="button" className="gl-link" onClick={() => navigate('/settings?tariff=1')}>{t.refine}</button>}
          </div>
        </> : <>
          <p className="rp-line">{t.none}</p>
          <Link to="/mode" className="btn btn--secondary">{t.setOnHome}</Link>
        </>}
      </section>}

      {/* 목표로 쓸 수 있는 전기(D-053): 서버가 요금표로 계산한 추정. 값이 없으면 그리지 않는다. */}
      {saving && hasPlan(plan) && <section className="rp-card" aria-labelledby="rp-plan">
        <div className="gl-card__head"><h2 id="rp-plan">{oc.plan.title}</h2><DataTag kind="estimate"/></div>
        <PlanLines plan={plan} coolingPowerW={coolingPowerW}/>
      </section>}

      <section className="rp-card" aria-labelledby="rp-behavior">
        <h2 id="rp-behavior">{t.behaviorTitle}</h2>
        {loading && !report && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
        {error && <DataStatus title={oj.report.loadFailed} text={error}><Button variant="secondary" disabled={loading} onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}
        {report && (hasRecord ? <>
          <ul className="rp-nums">{counts.map(c => <li key={c.key}><b>{c.n}{t.unit}</b><span>{t.counts[c.key as keyof typeof t.counts]}</span></li>)}</ul>
          {(hotToOk > 0 || okRate !== null) && <>
            <h3 className="rp-sub">{t.changesTitle}</h3>
            <ul className="rp-changes">
              {hotToOk > 0 && <li>{t.hotToOk(hotToOk)}</li>}
              {okRate !== null && <li>{t.okRate(okRate)}</li>}
            </ul>
          </>}
        </> : <p className="rp-line">{t.empty}</p>)}
      </section>

      <Link className="btn btn--secondary" to="/history">{oj.report.toHistory}</Link>
    </main>
    <BottomNav current="report"/>
  </div>;
}
