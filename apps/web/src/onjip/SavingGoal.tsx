// 비용 절감 모드의 목표 진행 줄. 서버 리포트(/report, 최근 period_days일)의 '아낀 요금(어림)'과 이 기기의 목표 금액을 견준다.
// 요금 환산 기준이 아직 없으면(saved_won이 null) 금액을 지어내지 않고 '확인 중'이라고 밝힌다.
import { Link } from 'react-router-dom';
import type { ReportOut } from '../contracts';
import { oj } from './copy';

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;

export function SavingGoal({ report, goal, failed }: { report?: ReportOut; goal: number | null; failed?: boolean }) {
  const t = oj.saving;
  const saved = report?.saved_won ?? null;
  const pct = saved !== null && goal ? Math.min(100, Math.round((saved / goal) * 100)) : null;
  return <section className="oj-goal" aria-labelledby="oj-goal-title">
    <h2 id="oj-goal-title" className="oj-goal__title">{t.title}</h2>
    {failed ? <p className="oj-goal__text">{t.failed}</p>
      : !report ? <p className="oj-goal__text">{oj.home.loading}</p>
      : saved === null ? <p className="oj-goal__text">{t.pending}</p>
      : <>
        <p className="oj-goal__big">{won(saved)}<small> {t.savedLabel(report.period_days)}</small></p>
        {goal && pct !== null ? <>
          <div className="oj-goal__bar" role="img" aria-label={t.progressLabel(pct)}><span style={{ width: `${pct}%` }}/></div>
          <p className="oj-goal__text">{t.goalLine(won(goal), pct)}</p>
        </> : <p className="oj-goal__text">{t.noGoal} <Link to="/mode" className="text-link">{t.setGoal}</Link></p>}
        <p className="oj-foot">{t.estimateNote}</p>
      </>}
  </section>;
}
