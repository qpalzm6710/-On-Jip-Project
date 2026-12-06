// '오늘의 냉방 가이드' 카드(절약 모드). 홈과 리포트가 같이 쓴다.
// 서버가 요금표로 계산한 '하루 냉방 시간 여유(delta_cooling_hours_per_day)'만 보여 준다. 이번 달 사용 금액은 서버에 없어 시연(demo)에서만 예시로 그린다.
import type { ReactNode } from 'react';
import type { TariffPlanOut } from '../contracts';
import { SAMPLE_EXPECTED_WON, won } from './Goal';
import { GoalGauge } from './GoalGauge';
import { hasCoolingMargin, hoursPerDayRange } from './Plan';

export function CoolingGuide({ plan, coolingW, goal, demo, monthLabel, footer, report = false, expected = null }: { plan: TariffPlanOut | undefined; coolingW: number | null; goal: number; demo: boolean; monthLabel: string; footer?: ReactNode; report?: boolean; expected?: number | null }) {
  if (!hasCoolingMargin(plan)) return null;
  const room = (plan.delta_kwh ?? 0) >= 0;
  const span = hoursPerDayRange(plan.delta_cooling_hours_per_day);
  const pct = Math.round(SAMPLE_EXPECTED_WON / goal * 100);
  return <section className="wm-sec wm-cg" aria-labelledby="wm-cg-t">
    <div className="wm-cg__head"><h2 id="wm-cg-t" className="wm-sec__title">오늘의 냉방 가이드</h2><span className="wm-cg__pill">절약 모드</span></div>
    <div className="wm-cg__panel">
      <p className="wm-cg__big">{room ? `하루 ${span} 더 사용해도 이번 달 목표 안에 있어요` : `하루 ${span}만 덜 사용하면 이번 달 목표에 맞아요`}</p>
      {!room && <p className="wm-cg__sub">더운 날은 참지 말고 켜세요. 건강이 먼저예요.</p>}
      <hr className="wm-cg__rule"/>
      {report
        ? <>
          {expected !== null && <>
            <p className="wm-cg__row"><span>이번 달 전기요금</span><b>{won(expected)}</b></p>
            <p className="wm-cg__row"><span>목표 {won(goal)}</span><b>{Math.round(expected / goal * 100)}%</b></p>
            <GoalGauge used={expected} goal={goal} label="목표 대비 예상 사용 현황"/>
          </>}
        </>
        : <>
          <p className="wm-cg__row"><span>이번 달 목표</span><b>{won(goal)}</b></p>
          {demo && <>
            <p className="wm-cg__row"><span>현재 사용 금액</span><b>{won(SAMPLE_EXPECTED_WON)} ({pct}%)</b></p>
            <GoalGauge used={SAMPLE_EXPECTED_WON} goal={goal} label="이번 달 목표 대비 현재 사용 금액(예시)"/>
          </>}
        </>}
    </div>
    <p className="wm-cg__foot wm-cg__foot--note">지난달 사용 패턴과 이번 달 목표를 바탕으로 계산한 예상이에요.</p>
    <p className="wm-cg__foot"><span>{coolingW ? `에어컨 ${coolingW.toLocaleString('ko-KR')}W 기준` : '에어컨 소비전력은 일반 값으로 어림했어요'}</span>{demo && <span>{monthLabel} 기준 예시</span>}</p>
    {footer}
  </section>;
}
