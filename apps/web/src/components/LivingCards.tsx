// [D-033] 생활 안내(빨래·밤·제습·결로). 4단계 권고 옆에 붙는 참고 안내다.
// 기준이 아직 현장에서 확인되지 않은 값이라 카드마다 '시범 기준'을 밝힌다. 문구는 서버가 준 그대로 쓴다.
import type { HomeResponse } from '../contracts';
import { ko } from '../copy/ko';

export function LivingCards({ home }: { home: HomeResponse }) {
  const cards = home.living_cards ?? [];
  if (cards.length === 0) return null;
  const t = ko.living;
  return <section className="living" aria-labelledby="living-title">
    <h2 id="living-title" className="type-heading">{t.title}</h2>
    <ul className="living__list">
      {cards.map(card => <li key={card.code} className="living__item">
        <p className="living__head">
          <span className="type-caption text-sub">{t.kind[card.kind]}</span>
          <span className="living__trial type-caption">{t.trial}</span>
        </p>
        <h3 className="type-body-medium">{card.title}</h3>
        <p className="type-body text-body">{card.message}</p>
        {card.basis.length > 0 && <p className="type-caption text-sub">{t.basis(card.basis)}</p>}
      </li>)}
    </ul>
    <p className="type-caption text-sub">{t.trialNote}</p>
  </section>;
}
