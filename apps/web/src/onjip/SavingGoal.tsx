// 비용 절감 모드의 목표 한 줄. 이 기기에 저장한 '한 달에 아끼고 싶은 금액'만 보여 준다.
// 아낀 요금(원)을 계산해 목표와 견주지는 않는다(우리 집 값 기반 환산은 하지 않기로 했다).
import { Link } from 'react-router-dom';
import { oj } from './copy';

export function SavingGoal({ goal }: { goal: number | null }) {
  const t = oj.saving;
  return <section className="oj-goal" aria-labelledby="oj-goal-title">
    <h2 id="oj-goal-title" className="oj-goal__title">{t.title}</h2>
    {goal ? <p className="oj-goal__big">{goal.toLocaleString('ko-KR')}원<small> {t.perMonth}</small></p> : <p className="oj-goal__text">{t.noGoal}</p>}
    <p className="oj-goal__text"><Link to="/mode" className="text-link">{goal ? t.change : t.setGoal}</Link></p>
  </section>;
}
