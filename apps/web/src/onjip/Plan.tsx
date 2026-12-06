// 목표 금액으로 쓸 수 있는 전기(D-053). 서버가 요금표로 계산한 추정만 보여 준다.
// '이번 달에 지금까지 쓴 요금'은 서버도 계산하지 않는다(검침값을 받지 않는다). 그래서 진행률은 그리지 않는다.
// 표현 원칙(멘토 피드백): 근거를 함께 보여 주고, 범위와 하루 단위로 말하고, "줄여야 해요" 대신 여유로 말하며, 이상한 값은 먼저 되묻는다.
import { Link } from 'react-router-dom';
import type { TariffPlanOut } from '../contracts';
import { monthDay } from '../format';
import { oc } from './connect-copy';
import { won } from './Goal';
import { readLocal } from './store';

/** 지난달 사용량이 이만큼 이상이면 관리비 전체 금액을 넣은 것은 아닌지 먼저 묻는다(요금 테스트 케이스 G06, 1인 가구 기준 예시). */
export const LARGE_USAGE_KWH = 600;

const fmt = (v: number, digits = 0) => v.toLocaleString('ko-KR', { maximumFractionDigits: digits });
/** 사용량은 5kWh 단위의 범위로: 47.3 → "45~50kWh". 이미 5의 배수면 "45kWh". */
export function kwhRange(v: number): string {
  const a = Math.abs(v), lo = Math.floor(a / 5) * 5, hi = Math.ceil(a / 5) * 5;
  return lo === hi ? `${fmt(lo)}kWh` : `${fmt(lo)}~${fmt(hi)}kWh`;
}
/** 하루 냉방 시간은 정수 범위로: 2.3 → "2~3시간", 0.4 → "1시간 안쪽". */
export function hoursPerDayRange(v: number): string {
  const a = Math.abs(v), lo = Math.floor(a), hi = Math.ceil(a);
  if (hi === 0) return '1시간 안쪽';
  if (lo === 0) return `${hi}시간 안쪽`;
  return lo === hi ? `${lo}시간` : `${lo}~${hi}시간`;
}

/** 시연(데모)에서만 쓰는 예시 계획: 화면 모양용이며 실제 계산이 아니다. */
export const SAMPLE_PLAN: TariffPlanOut = { tariff_source: 'sample', tariff_effective_from: '2026-06-01', period_start: '2026-11-01', period_end: '2026-11-30', period_basis: 'calendar_month', prorated: false, contract_type: 'low_voltage', contract_basis: 'assumed', discount_won: 0, last_usage_kwh: 300, last_usage_basis: 'from_bill', budget_won: 50000, budget_kwh: 346, budget_too_low: false, delta_kwh: 46.2, delta_cooling_hours: 70, delta_cooling_hours_per_day: 2.3 };

/** 홈 한 줄 안내에 쓸 수 있는가: 목표 안에서 남는(또는 줄일) 하루 냉방 시간이 계산된 경우만. */
export const hasCoolingMargin = (plan: TariffPlanOut | undefined): plan is TariffPlanOut & { delta_cooling_hours_per_day: number } =>
  hasPlan(plan) && !plan.budget_too_low && plan.delta_cooling_hours_per_day != null;

/** 보여 줄 값이 있는가. 목표가 없으면 그릴 것이 없다. */
export const hasPlan = (plan: TariffPlanOut | undefined): plan is TariffPlanOut => !!plan && plan.budget_won != null;

export function PlanLines({ plan, coolingPowerW }: { plan: TariffPlanOut; coolingPowerW?: number | null }) {
  const t = oc.plan;
  if (plan.budget_too_low || plan.budget_kwh == null) return <p className="gl-hint">{t.tooLow}</p>;
  const delta = plan.delta_kwh, daily = plan.delta_cooling_hours_per_day;
  const last = plan.last_usage_kwh;
  const bill = readLocal().lastMonthBillWon;
  const basis = last == null ? null
    : plan.last_usage_basis === 'from_bill' ? t.basisBill(bill ? won(bill) : null, kwhRange(last))
    : t.basisEntered(`${fmt(last)}kWh`);
  return <>
    <p className="type-body-medium">{t.budgetKwh(`${fmt(plan.budget_kwh)}kWh`)}</p>
    {last != null && last >= LARGE_USAGE_KWH && <p role="note" className="gl-hint plan-check">{t.largeUsage(`${fmt(last)}kWh`)} <Link to="/settings" className="wm-link">{t.largeUsageFix}</Link></p>}
    {delta == null ? <p className="gl-hint">{t.needLast}</p>
      : <p className="type-body">{delta >= 0 ? t.room(kwhRange(delta)) : t.cut(kwhRange(delta))}</p>}
    {delta != null && daily != null && <p className="type-body">{delta >= 0 ? t.coolRoom(hoursPerDayRange(daily)) : t.coolCut(hoursPerDayRange(daily))}</p>}
    {basis && <p className="gl-hint plan-hint">{basis}</p>}
    {delta != null && daily != null && <p className="gl-hint">{coolingPowerW ? t.powerBasis(`${fmt(coolingPowerW)}W`) : t.powerBasisAssumed} <Link to="/settings" className="wm-link">{t.change}</Link></p>}
    <p className="gl-hint plan-hint">{t.period(monthDay(plan.period_start), monthDay(plan.period_end))}</p>
    <p className="gl-hint plan-hint">{t.estimate}</p>
  </>;
}
