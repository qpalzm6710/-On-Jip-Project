// [D-034] 내 기록의 뽀송 캐시 카드. 금액이 아니라 행동으로 쌓인 포인트이고, 아직 쓸 곳이 없다는 것을 함께 밝힌다.
import type { PointsOut } from '../contracts';
import { ko } from '../copy/ko';

export function PointsCard({ points }: { points: PointsOut }) {
  const t = ko.points;
  return <section className="points-card" aria-labelledby="points-title">
    <h2 id="points-title" className="type-heading">{t.name}</h2>
    <p className="points-card__balance type-title">{t.amount(points.balance)}</p>
    <p className="type-caption text-sub">{t.today(points.today_earned, points.daily_cap)}</p>
    <ul className="points-card__notes type-caption text-sub">
      <li>{t.notes.selfReport}</li>
      <li>{points.redeemable ? t.notes.redeemable : t.notes.notRedeemable}</li>
      <li>{t.notes.hiddenWhenHot}</li>
    </ul>
  </section>;
}
