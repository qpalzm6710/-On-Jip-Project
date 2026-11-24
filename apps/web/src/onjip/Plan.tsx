// 목표 금액으로 쓸 수 있는 전기(D-053). 서버가 요금표로 계산한 추정만 보여 준다.
// '이번 달에 지금까지 쓴 요금'은 서버도 계산하지 않는다(검침값을 받지 않는다). 그래서 진행률은 그리지 않는다.
import type { TariffPlanOut } from '../contracts';
import { monthDay } from '../format';
import { oc } from './connect-copy';

const kwh = (v: number) => `${Math.abs(v).toLocaleString('ko-KR', { maximumFractionDigits: 0 })}kWh`;
const hours = (v: number) => `${Math.abs(v).toLocaleString('ko-KR', { maximumFractionDigits: 0 })}시간`;
const perDay = (v: number) => `${Math.abs(v).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}시간`;

/** 보여 줄 값이 있는가. 목표가 없으면 그릴 것이 없다. */
export const hasPlan = (plan: TariffPlanOut | undefined): plan is TariffPlanOut => !!plan && plan.budget_won != null;

export function PlanLines({ plan }: { plan: TariffPlanOut }) {
  const t = oc.plan;
  if (plan.budget_too_low || plan.budget_kwh == null) return <p className="gl-hint">{t.tooLow}</p>;
  const delta = plan.delta_kwh, cool = plan.delta_cooling_hours, daily = plan.delta_cooling_hours_per_day;
  return <>
    <p className="type-body-medium">{t.budgetKwh(kwh(plan.budget_kwh))}</p>
    {delta == null ? <p className="gl-hint">{t.needLast}</p>
      : <p className="type-body">{delta >= 0 ? t.more(kwh(delta)) : t.less(kwh(delta))}</p>}
    {delta != null && cool != null && daily != null && <p className="type-body">{delta >= 0 ? t.hoursMore(hours(cool), perDay(daily)) : t.hoursLess(hours(cool), perDay(daily))}</p>}
    <p className="gl-hint">{t.period(monthDay(plan.period_start), monthDay(plan.period_end))} · {t.estimate}</p>
  </>;
}
