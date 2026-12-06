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
import type { HouseholdOut, MetaOut, ReportOut, TariffPlanOut } from '../contracts';
import { ko } from '../copy/ko';
import { oc } from '../onjip/connect-copy';
import { oj } from '../onjip/copy';
import { modeOf, SAMPLE_EXPECTED_WON, won } from '../onjip/Goal';
import { hasPlan, PlanLines } from '../onjip/Plan';
import { dayOf, todayKey, toMoments } from '../onjip/record';
import { readLocal } from '../onjip/store';
import { useHistory } from '../onjip/useHistory';

/** 데모 화면 모양용 예시. 실제 값이 아니다(화면에 '예시 데이터'로 표시). */
/** 시간 환산 가정값(팀 확정 전): 환기·커튼 한 번이 에어컨을 켜지 않아도 된 시간. 위험 단계 냉방은 세지 않는다. */
const HOURS_PER_ACTION = 1.5;
const SAMPLE = { expected: SAMPLE_EXPECTED_WON, savedWon: 12400, kwh: 145, prevKwh: 160, bills: [{ m: 8, won: 41000 }, { m: 9, won: 35000 }, { m: 10, won: null as number | null }, { m: 11, won: 28600 }], saved: [0, 6200, 0, 12400] };

/** 데모 화면 모양용 '목표까지 여유' 예시. 실제 계산이 아니다(화면에 '예시 데이터'로 표시). */
const SAMPLE_PLAN: TariffPlanOut = { tariff_source: 'sample', tariff_effective_from: '2026-06-01', period_start: '2026-11-01', period_end: '2026-11-30', period_basis: 'calendar_month', prorated: false, contract_type: 'low_voltage', contract_basis: 'assumed', discount_won: 0, last_usage_kwh: 300, last_usage_basis: 'from_bill', budget_won: 50000, budget_kwh: 346, budget_too_low: false, delta_kwh: 46.2, delta_cooling_hours: 70, delta_cooling_hours_per_day: 2.3, days_total: 30, days_left: 30 };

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
  const [plan, setPlan] = useState<TariffPlanOut>();
  const [coolingPowerW, setCoolingPowerW] = useState<number | null>(null);
  useEffect(() => {
    if (demo) return; // 데모는 화면 모양용 예시를 쓴다
    api<TariffPlanOut>('/api/v1/tariff/plan').then(setPlan, () => setPlan(undefined)); // 목표까지 여유: 서버가 요금표로 계산한 추정
    api<HouseholdOut>('/api/v1/households/current').then(h => setCoolingPowerW(h.cooling_power_w ?? null), () => setCoolingPowerW(null));
  }, [demo]);
  const planShown = demo ? SAMPLE_PLAN : plan;

  const local = readLocal();
  const goal = local.savingGoalWon;
  const saving = modeOf(local) === 'saving';
  const real = report ? ownHouseWon(report) : null; // 우리 집 값으로 계산된 절감 금액만
  const shown = real ?? (demo ? SAMPLE.savedWon : null);
  const isSample = real === null && demo;
  // 예상 전기요금: 입력 정보를 바탕으로 한 참고값(실제 청구 요금 아님). 서버가 주지 않으면 없다. 데모에서만 화면 모양용 예시를 쓴다.
  const expected: number | null = demo ? SAMPLE.expected : null;
  const expectedPct = expected !== null && goal ? Math.round((expected / goal) * 100) : null;
  const [ty, tm] = todayKey().split('-').map(Number) as [number, number];
  const monthKey = `${ty}-${String(tm).padStart(2, '0')}-`;
  const recorded = SAMPLE.bills.map((b, i) => ({ ...b, m: ((tm - 4 + i + 12) % 12) + 1 })).filter((b): b is { m: number; won: number } => b.won !== null);
  const nowBill = recorded[recorded.length - 1], prevBill = recorded[recorded.length - 2];
  const bills = SAMPLE.bills.map((b, i) => ({ ...b, m: ((tm - 4 + i + 12) % 12) + 1 })); // 예시 막대의 달은 오늘 달에서 거슬러 센다

  const month = useMemo(() => {
    const moments = toMoments(items ?? []).filter(x => x.day.startsWith(monthKey));
    const guided = (items ?? []).filter(x => x.type === 'recommendation' && dayOf(x.occurred_at).startsWith(monthKey));
    return {
      guidedVent: guided.filter(x => x.action_code === 'VENTILATE').length,
      guidedCool: guided.filter(x => x.action_code === 'USE_COOLING').length,
      vent: moments.filter(x => x.kind === 'vent').length,
      cool: moments.filter(x => x.kind === 'cool').length,
      block: moments.filter(x => x.kind === 'other' && x.text.startsWith('햇빛을 가렸다')).length,
      log: moments.filter(x => x.group === 'act' && (x.kind === 'vent' || x.kind === 'cool' || (x.kind === 'other' && x.text.startsWith('햇빛을 가렸다')))).slice(-3).reverse(),
    };
  }, [items, monthKey]);

  return <div className="v3-page has-nav warm">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main warm__main">
      <header className="wm-top"><h1 className="wm-title">{r.title}</h1><span className="wm-date">{ty}년 {tm}월</span></header>
      {error && <DataStatus title={r.loadFailed} text={error}><Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}

      {month.vent + month.block + month.cool > 0 && <section className="wm-sec wm-sec--first" aria-labelledby="rp-sum">
        <h2 id="rp-sum" className="wm-sec__title">{r.sumTitle}</h2>
        {month.vent + month.block > 0 && <>
          <p className="wm-line">{r.sumLabel}</p>
          <p className="wm-big wm-big--ink">{r.sumBig(Math.round((month.vent + month.block) * HOURS_PER_ACTION))}</p>
          <p className="wm-note wm-note--one">{r.sumVent} {month.vent}회 · {r.sumBlock} {month.block}회</p>
          <details className="hr-more"><summary>{r.sumHow}</summary><p className="wm-note">{r.sumNote}</p></details>
        </>}
        {month.cool > 0 && <p className="wm-line">{r.sumSafe}</p>}
      </section>}

      {saving && <section className="wm-sec" aria-labelledby="rp-goal">
        {/* 목표는 가입 때(시작 흐름 모드 단계) 정한다. 여기서는 정해 둔 목표와 예상 요금을 한 카드로 보고, 목표만 고친다. */}
        <h2 id="rp-goal" className="wm-sec__title">{r.goalTitle}{isSampleTag(demo, r)}</h2>
        {goal !== null ? <>
          {expected !== null && expectedPct !== null ? <>
            <p className="wm-big wm-big--ink">{won(expected)}</p>
            <p className="wm-goal-bar__row"><span>{r.goalOf(won(goal))}</span><b>{expectedPct}%</b></p>
            <div className="wm-progress" style={{ height: 8, borderRadius: 4, background: '#dde8d0', overflow: 'hidden' }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, expectedPct)} aria-label={r.vsTitle}><i style={{ display: 'block', height: '100%', borderRadius: 4, background: '#a9bf92', width: `${Math.min(100, expectedPct)}%` }}/></div>
            <p className="wm-note">{expectedPct > 100 ? r.vsOver : r.vsUnder}</p>
          </> : <>
            <p className="wm-big">{won(goal)}</p>
            <p className="wm-note">{r.expectedPending}</p>
          </>}
          <p className="wm-note"><Link to="/mode" className="wm-link">{r.goalEdit}</Link></p>
        </> : <>
          <p className="wm-big wm-big--none">–</p>
          <p className="wm-note">{r.goalNone} <Link to="/mode" className="wm-link">{r.goalEdit}</Link></p>
        </>}
        {(shown !== null || hasPlan(planShown) || real === null) && <details className="hr-more">
          <summary>{r.moreTitle}</summary>
          {shown !== null && <p className="wm-line">{r.saveTitle} <b>{won(shown)}</b> <span className="wm-tag">{isSample ? r.sampleShort : r.estimateTag(report?.period_days ?? 7)}</span></p>}
          {real === null && <p className="wm-note">{shown === null ? `${r.needTariff} ` : ''}<Link to="/settings?tariff=1" className="wm-link">{r.needTariffLink}</Link></p>}
          {hasPlan(planShown) && <><h3 className="wm-note">{oc.plan.title}</h3><PlanLines plan={planShown} coolingPowerW={demo ? 600 : coolingPowerW}/></>}
        </details>}
      </section>}

      {!saving && <section className="wm-sec" aria-labelledby="rp-switch">
        <h2 id="rp-switch" className="wm-sec__title">{r.switchTitle}</h2>
        <p className="wm-find wm-find--wait">{r.switchText}</p>
        <p className="wm-note"><Link to="/mode" className="wm-link">{r.switchLink}</Link></p>
      </section>}

      {!saving && <section className="wm-sec" aria-labelledby="rp-kwh">
        <h2 id="rp-kwh" className="wm-sec__title">{r.kwhTitle}{isSampleTag(demo, r)}</h2>
        {demo ? <dl className="wm-nums">
          <div><dt>{r.kwhNow}</dt><dd>{SAMPLE.kwh}<small>kWh</small></dd></div>
          <div><dt>{r.kwhPrev}</dt><dd>{SAMPLE.prevKwh}<small>kWh</small></dd></div>
        </dl> : <p className="wm-note">{r.kwhPending}</p>}
        {demo && <p className="wm-note">{r.kwhDiff(SAMPLE.prevKwh - SAMPLE.kwh)}</p>}
        {report?.saved_kwh != null && real !== null && <p className="wm-note">{r.savedKwh(report.saved_kwh)}</p>}
      </section>}

      {!saving && <section className="wm-sec" aria-labelledby="rp-exp2">
        <h2 id="rp-exp2" className="wm-sec__title">{r.expectedTitle}{isSampleTag(demo, r)}</h2>
        {expected !== null ? <><p className="wm-big wm-big--ink">{won(expected)}</p></> : <p className="wm-note">{r.expectedPending}</p>}
        {demo && <><BillBars bills={bills} saved={SAMPLE.saved} label={r.billChartLabel} goal={goal} noneLabel={r.billNone}/></>}
      </section>}

      {saving && <section className="wm-sec" aria-labelledby="rp-bill">
        <h2 id="rp-bill" className="wm-sec__title">{r.billTitle}{isSampleTag(demo, r)}</h2>
        {demo ? <>
          {nowBill && prevBill && <>
            <p className="wm-line">{prevBill.m}월보다 <b className="rp-em">{won(Math.abs(nowBill.won - prevBill.won))}</b> {nowBill.won <= prevBill.won ? '적게' : '많이'} 나올 것 같아요</p>
            <p className="wm-note">{r.billAvg(recorded.slice(0, -1).length, won(Math.round(recorded.slice(0, -1).reduce((a, b) => a + b.won, 0) / recorded.slice(0, -1).length)))}</p>
          </>}
          <BillBars bills={bills} saved={SAMPLE.saved} label={r.billChartLabel} goal={goal} noneLabel={r.billNone}/>
          <p className="wm-note">{`${r.kwhDiff(SAMPLE.prevKwh - SAMPLE.kwh)}.${goal !== null ? '\n' + r.billGoalNote : ''}`}</p>
        </> : <p className="wm-note">{r.billPending}</p>}
      </section>}

      <section className="wm-sec" aria-labelledby="rp-log">
        <h2 id="rp-log" className="wm-sec__title">{r.logTitle}</h2>
        {month.log.length > 0 ? <ol className="ft-tl">{month.log.map(m => <li key={m.id}><time>{Number(m.day.slice(5, 7))}/{Number(m.day.slice(8, 10))} {m.time}</time><span className="ft-tl__main">{m.kind === 'vent' ? r.logVent : m.kind === 'cool' ? r.logCool : r.logBlock}</span></li>)}</ol> : <p className="wm-note">{r.logEmpty}</p>}
        <p className="wm-note"><Link to="/history" className="wm-link">{r.logMore}</Link></p>
      </section>

      <p className="wm-note plan-hint">{r.footNote}</p>
      {demo && <p className="wm-note plan-hint">{r.footDemo}</p>}
    </main>
    <BottomNav current="report"/>
  </div>;
}

function isSampleTag(demo: boolean, r: typeof oj.reportWarm) { return demo ? <span className="wm-tag">{r.sampleShort}</span> : null; }

/** 월별 전기요금 막대그래프. 스타일 시트 없이도 보이도록 SVG에 색과 위치를 직접 넣는다(막대가 사라지지 않게). 마지막 달이 진한 세이지, 나머지는 연한 세이지. 목표 금액은 점선, 기록이 없는 달(won=null)은 0원 막대 대신 '기록 없음'. */
function BillBars({ bills, saved, label, goal = null, noneLabel = '기록 없음', showSaved = true }: { bills: { m: number; won: number | null }[]; saved: number[]; label: string; goal?: number | null; noneLabel?: string; showSaved?: boolean }) {
  const W = 320, H = 160, BASE = 118, TOP = 22, GAP = 14;
  const bw = (W - GAP * (bills.length - 1)) / bills.length;
  const max = Math.max(...bills.map(b => b.won ?? 0), goal ?? 0, 1);
  const yOf = (v: number) => BASE - (v / max) * (BASE - TOP);
  const man = (v: number) => `${(v / 10000).toFixed(1)}만`;
  return <figure className="wm-vbars-svg" role="img" aria-label={label} style={{ margin: '16px 0 0' }}>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block' }} aria-hidden="true">
      {bills.map((b, i) => {
        const x = i * (bw + GAP), last = i === bills.length - 1;
        if (b.won === null) return <g key={b.m}>
          <text x={x + bw / 2} y={BASE - 8} textAnchor="middle" fontSize={10} fill="#7b8270">{noneLabel}</text>
          <line x1={x} x2={x + bw} y1={BASE - 1} y2={BASE - 1} stroke="#c9cfba" strokeWidth={2} strokeDasharray="4 3"/>
          <text x={x + bw / 2} y={BASE + 18} textAnchor="middle" fontSize={11} fill="#7b8270">{b.m}월</text>
        </g>;
        const h = Math.max(4, BASE - yOf(b.won));
        return <g key={b.m}>
          <rect className={last ? 'wm-bar wm-bar--on' : 'wm-bar'} x={x} y={BASE - h} width={bw} height={h} rx={6} fill={last ? '#a9bf92' : '#dde8d0'}/>
          <text x={x + bw / 2} y={BASE - h - 5} textAnchor="middle" fontSize={11} fill="#7b8270">{man(b.won)}</text>
          <text x={x + bw / 2} y={BASE + 18} textAnchor="middle" fontSize={11} fill="#7b8270">{b.m}월</text>
          {showSaved && <text className="wm-bar-save" x={x + bw / 2} y={BASE + 33} textAnchor="middle" fontSize={10} fill="#a9bf92">{saved[i] ? `−${saved[i]!.toLocaleString('ko-KR')}` : '–'}</text>}
        </g>;
      })}
      {goal !== null && <line x1={0} x2={W} y1={yOf(goal)} y2={yOf(goal)} stroke="#d98259" strokeWidth={1.5} strokeDasharray="5 4"/>}
    </svg>
  </figure>;
}
