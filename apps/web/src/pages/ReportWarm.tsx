// /report (따뜻한 미니멀): 전기요금 절감 리포트. 가장 큰 숫자는 예상 절감 금액이고, 그 아래로 목표 달성률 → 전력 사용량 → 전기요금 → 절약 실천 순서로 이어진다.
// 데이터 정직성(AGENTS 7항):
//  - 서버 /api/v1/report 는 '최근 period_days일'의 절감 추정만 준다(월간 전력 사용량·월별 전기요금·지난달 비교는 아직 없다).
//  - 절감 금액은 우리 집 값(tariff_basis === 'household')으로 계산된 경우에만 실제 추정으로 보여 준다. 평균 가구 기준 값은 보여 주지 않는다.
//  - 목표·지난달 요금은 사용자가 이 기기에 직접 입력한 값이다.
//  - 서버에 없는 값은 지어내지 않고 '서버 연동 필요'로 둔다. 데모(mode=demo)에서만 화면 모양을 보이는 '예시 데이터'(실제 아님)를 따로 표시한다.
//  - 월간 실천 횟수는 서버 기록(/api/v1/history)에서 이번 달 것만 센다. 창문·에어컨의 실제 작동은 감지하지 않는다.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, ModePill } from '../components/basics';
import { ownHouseWon } from '../components/ReportCard';
import type { MetaOut, ReportOut } from '../contracts';
import { ko } from '../copy/ko';
import { oj } from '../onjip/copy';
import { modeOf, won } from '../onjip/Goal';
import { dayOf, todayKey, toMoments } from '../onjip/record';
import { readLocal } from '../onjip/store';
import { useHistory } from '../onjip/useHistory';

/** 데모 화면 모양용 예시. 실제 값이 아니다(화면에 '예시 데이터'로 표시). */
const SAMPLE = { savedWon: 12400, kwh: 145, prevKwh: 160, bills: [{ m: 8, won: 41000 }, { m: 9, won: 35000 }, { m: 10, won: 31000 }, { m: 11, won: 28600 }], saved: [0, 6200, 9800, 12400] };

export function ReportWarm({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const r = oj.reportWarm;
  const demo = meta.mode === 'demo';
  const [report, setReport] = useState<ReportOut>();
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setReport(await api<ReportOut>('/api/v1/report')); } catch (e) { setError(messageOf(e)); onError(e); }
  }, [onError]);
  useEffect(() => { void load(); }, []); // 처음 한 번
  const { items } = useHistory(onError, true);

  const local = readLocal();
  const goal = local.savingGoalWon, lastBill = local.lastMonthBillWon;
  const saving = modeOf(local) === 'saving';
  const real = report ? ownHouseWon(report) : null; // 우리 집 값으로 계산된 절감 금액만
  const shown = real ?? (demo ? SAMPLE.savedWon : null);
  const isSample = real === null && demo;
  const pct = shown !== null && goal ? Math.min(100, Math.round((shown / goal) * 1000) / 10) : null;
  const [ty, tm] = todayKey().split('-').map(Number) as [number, number];
  const monthKey = `${ty}-${String(tm).padStart(2, '0')}-`;

  const month = useMemo(() => {
    const moments = toMoments(items ?? []).filter(x => x.day.startsWith(monthKey));
    const guided = (items ?? []).filter(x => x.type === 'recommendation' && dayOf(x.occurred_at).startsWith(monthKey));
    return {
      guidedVent: guided.filter(x => x.action_code === 'VENTILATE').length,
      guidedCool: guided.filter(x => x.action_code === 'USE_COOLING').length,
      vent: moments.filter(x => x.kind === 'vent').length,
      cool: moments.filter(x => x.kind === 'cool').length,
    };
  }, [items, monthKey]);
  const maxBill = Math.max(...SAMPLE.bills.map(b => b.won));

  return <div className="v3-page has-nav warm">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      <header className="wm-top"><h1 className="wm-title">{r.title}</h1><span className="wm-date">{ty}년 {tm}월</span></header>
      {error && <DataStatus title={r.loadFailed} text={error}><Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}

      <section className="wm-sec wm-sec--first" aria-labelledby="rp-save">
        <h2 id="rp-save" className="wm-sec__title">{r.saveTitle}</h2>
        {shown !== null ? <>
          <p className="wm-big">{won(shown)}</p>
          <p className="wm-note">{isSample ? r.sampleTag : r.estimateTag(report?.period_days ?? 7)}</p>
        </> : <>
          <p className="wm-big wm-big--none">–</p>
          <p className="wm-note">{r.needTariff} <Link to="/settings?tariff=1" className="wm-link">{r.needTariffLink}</Link></p>
        </>}
        {saving && (goal !== null ? <div className="wm-goal-bar">
          <p className="wm-goal-bar__row"><span>{r.goal}</span><b>{won(goal)}</b></p>
          {pct !== null ? <>
            <div className="wm-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={r.goalRate}><i style={{ width: `${pct}%` }}/></div>
            <p className="wm-note">{r.rate(pct)}{isSample ? ` · ${r.sampleShort}` : ` · ${r.rateBasis(report?.period_days ?? 7)}`}</p>
          </> : <p className="wm-note">{r.rateNone}</p>}
          <Link to="/mode" className="wm-link">{r.goalChange}</Link>
        </div> : <p className="wm-note"><Link to="/mode" className="wm-link">{r.goalSet}</Link></p>)}
        {!saving && <p className="wm-note">{r.comfortMode} <Link to="/mode" className="wm-link">{r.modeChange}</Link></p>}
      </section>

      <section className="wm-sec" aria-labelledby="rp-kwh">
        <h2 id="rp-kwh" className="wm-sec__title">{r.kwhTitle}{isSampleTag(demo, r)}</h2>
        {demo ? <dl className="wm-nums">
          <div><dt>{r.kwhNow}</dt><dd>{SAMPLE.kwh}<small>kWh</small></dd></div>
          <div><dt>{r.kwhPrev}</dt><dd>{SAMPLE.prevKwh}<small>kWh</small></dd></div>
        </dl> : <p className="wm-note">{r.kwhPending}</p>}
        {demo && <p className="wm-note">{r.kwhDiff(SAMPLE.prevKwh - SAMPLE.kwh)}</p>}
        {report?.saved_kwh != null && real !== null && <p className="wm-note">{r.savedKwh(report.saved_kwh)}</p>}
      </section>

      <section className="wm-sec" aria-labelledby="rp-bill">
        <h2 id="rp-bill" className="wm-sec__title">{r.billTitle}{isSampleTag(demo, r)}</h2>
        {lastBill !== null && <p className="wm-line">{r.lastBill(won(lastBill))} <span className="wm-tag">{r.inputTag}</span></p>}
        {demo ? <>
          <p className="wm-line">{r.billNow(won(SAMPLE.bills[3]!.won))}</p>
          <figure className="wm-vbars" role="img" aria-label={r.billChartLabel}>
            {SAMPLE.bills.map((b, i) => <div key={b.m} className={i === SAMPLE.bills.length - 1 ? 'is-on' : undefined}>
              <i style={{ height: `${(b.won / maxBill) * 100}%` }}/><span>{b.m}월</span><small>{SAMPLE.saved[i] ? `−${SAMPLE.saved[i]!.toLocaleString('ko-KR')}` : '–'}</small>
            </div>)}
          </figure>
          <p className="wm-note">{r.billChartNote}</p>
        </> : <p className="wm-note">{r.billPending}</p>}
      </section>

      <section className="wm-sec" aria-labelledby="rp-act">
        <h2 id="rp-act" className="wm-sec__title">{r.actTitle}</h2>
        <dl className="wm-nums">
          <div><dt>{r.guidedVent}</dt><dd>{month.guidedVent}<small>회</small></dd></div>
          <div><dt>{r.doneVent}</dt><dd>{month.vent}<small>회</small></dd></div>
          <div><dt>{r.guidedCool}</dt><dd>{month.guidedCool}<small>회</small></dd></div>
          <div><dt>{r.doneCool}</dt><dd>{month.cool}<small>회</small></dd></div>
        </dl>
        <p className="wm-note">{r.actNote}</p>
      </section>

      <ul className="wm-list">
        <li><Link to="/record"><span>{r.toRecord}</span><b aria-hidden="true">›</b></Link></li>
        <li><Link to="/report/cost"><span>{r.oldReport}</span><b aria-hidden="true">›</b></Link></li>
      </ul>
    </main>
    <BottomNav current="report"/>
  </div>;
}

function isSampleTag(demo: boolean, r: typeof oj.reportWarm) { return demo ? <span className="wm-tag">{r.sampleShort}</span> : null; }
