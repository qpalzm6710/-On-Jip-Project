// 오늘 써도 되는 전기요금(D-089). 절약 모드 홈에서 목표를 '오늘 하루 몫'으로 바꿔 보여 준다.
// 계산은 서버가 한다(/api/v1/tariff/plan). 화면은 값을 만들지 않는다.
//  - 지금까지 쓴 요금을 입력했으면: (목표 − 지금까지 쓴 요금) ÷ 입력한 날부터 기간 끝까지의 일수
//  - 입력하지 않았으면: 목표 ÷ 기간 일수 (서버는 검침값을 받지 않아 쓴 요금을 모른다. 지어내지 않는다)
// '냉방비'라고 하지 않는다. 목표가 전기요금 전체에 대한 것이고, 냉방만 따로 잰 값이 없기 때문이다.
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { Button } from '../components/basics';
import type { TariffPlanOut } from '../contracts';
import { monthDay } from '../format';
import { oc } from './connect-copy';
import { won } from './Goal';

const digits = (v: string) => v.replace(/[^0-9]/g, '');
const SO_FAR_MAX = 10_000_000; // 서버 입력 상한과 같다

/** 보여 줄 하루 몫이 있는가. 목표가 없으면 서버가 값을 주지 않는다. */
export const hasAllowance = (plan: TariffPlanOut | null | undefined): plan is TariffPlanOut & { daily_allowance_won: number } =>
  !!plan && typeof plan.daily_allowance_won === 'number' && plan.budget_won != null;

export function AllowanceLine({ plan, onSaved }: { plan: TariffPlanOut & { daily_allowance_won: number }; onSaved: (plan: TariffPlanOut) => void }) {
  const t = oc.allowance, id = useId();
  const [raw, setRaw] = useState(plan.bill_so_far_won != null ? String(plan.bill_so_far_won) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const value = raw === '' ? null : Number(raw);
  const valid = value !== null && Number.isFinite(value) && value >= 0 && value <= SO_FAR_MAX;
  const soFar = plan.daily_allowance_basis === 'so_far' && plan.bill_so_far_won != null && plan.bill_so_far_on != null;

  async function save(next: number | null) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await api('/api/v1/households/current', 'PATCH', { bill_so_far_won: next });
      onSaved(await api<TariffPlanOut>('/api/v1/tariff/plan'));
      if (next === null) setRaw('');
    } catch { setError(t.saveFailed); }
    finally { setBusy(false); }
  }

  return <section className="wm-sec" aria-labelledby={`${id}-t`}>
    <p className="wm-goal-bar__row"><span id={`${id}-t`}>{t.title}<span className="wm-tag">{t.tag}</span></span><b>{plan.over_budget ? t.none : t.about(won(plan.daily_allowance_won))}</b></p>
    <p className="wm-note">{plan.over_budget ? t.over(won(plan.budget_won as number))
      : soFar ? t.basisSoFar(monthDay(plan.bill_so_far_on as string), won(plan.bill_so_far_won as number), plan.daily_allowance_days ?? plan.days_left)
      : t.basisEven(won(plan.budget_won as number), plan.daily_allowance_days ?? plan.days_total)}</p>
    <details className="hr-more">
      <summary>{soFar ? t.editSummary : t.enterSummary}</summary>
      <div className="ms-field">
        <label htmlFor={`${id}-i`}>{t.inputLabel}</label>
        <div className="ms-input"><input id={`${id}-i`} type="text" inputMode="numeric" autoComplete="off" placeholder={t.placeholder} value={raw ? Number(raw).toLocaleString('ko-KR') : ''} aria-describedby={`${id}-h`} onChange={e => { setRaw(digits(e.target.value)); setError(''); }}/><span aria-hidden="true">{t.won}</span></div>
        <p id={`${id}-h`} className="ms-hint">{t.inputHint}</p>
        {error && <p role="alert" className="ms-hint">{error}</p>}
        <Button disabled={!valid || busy} onClick={() => valid && void save(value)}>{t.save}</Button>
        {soFar && <button type="button" className="wm-link" disabled={busy} onClick={() => void save(null)}>{t.clear}</button>}
      </div>
    </details>
  </section>;
}

/** 홈에 두는 묶음: 계획을 읽어 오고, 하루 몫이 있을 때만 그린다(목표가 없거나 읽지 못하면 아무것도 그리지 않는다). */
export function Allowance() {
  const [plan, setPlan] = useState<TariffPlanOut | null>(null);
  useEffect(() => {
    let alive = true;
    api<TariffPlanOut>('/api/v1/tariff/plan').then(p => { if (alive) setPlan(p); }, () => { if (alive) setPlan(null); });
    return () => { alive = false; };
  }, []);
  return hasAllowance(plan) ? <AllowanceLine plan={plan} onSaved={setPlan}/> : null;
}
