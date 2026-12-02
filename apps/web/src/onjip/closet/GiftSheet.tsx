// 보상 안내: 도장을 찍은 뒤 리본 맨 작은 상자가 나타나고, 눌러서 열면 포장지 사이로 새 소품이 올라와 이름·설명·서비스와의 연결을 보여 준다.
// 받았다고 자동으로 달지 않고, '숨숨이 꾸미기'(장착하러 가기) / '나중에 할래'를 고른다. 상자를 열지 않고 닫으면 선물은 다음에 다시 보인다.
// 움직임은 짧고 부드럽게, '움직임 줄이기' 설정이면 열린 모습으로 바로 바뀐다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/basics';
import type { Item } from './items';
import { Miniature } from './Miniature';
import { markTold, readCloset, untold } from './store';
import { useCloset } from './useCloset';

/** 안내할 선물이 있으면 그 아이템들. close(false)는 상자를 열지 않고 닫은 것이라 이번 화면에서만 숨긴다. */
export function useGift(): { items: Item[]; close: (opened?: boolean) => void } {
  const s = useCloset();
  const [hidden, setHidden] = useState(false);
  const items = useMemo(() => hidden ? [] : untold(s), [s, hidden]);
  return { items, close: (opened = true) => { if (opened) markTold(untold(readCloset())); setHidden(true); } };
}

const Star = ({ x, y, s, d }: { x: number; y: number; s: number; d: number }) => <path className="dh-star" style={{ animationDelay: `${d}s` }} transform={`translate(${x} ${y}) scale(${s})`} d="M0-10 3-3 10 0 3 3 0 10-3 3-10 0-3-3Z"/>;

export function GiftSheet({ items, onClose }: { items: Item[]; onClose: (go: boolean, opened: boolean) => void }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    box.current?.focus();
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  const many = items.length > 1, special = items.some(i => i.special);
  return <div className="dh-scrim" role="dialog" aria-modal="true" aria-labelledby="dh-gift-t" onKeyDown={e => { if (e.key === 'Escape') onClose(false, open); }}>
    <div className={`dh-gift${open ? ' is-open' : ''}`} data-testid="gift">
      <h2 id="dh-gift-t" className="dh-gift__title">{open ? (many ? `새 소품 ${items.length}개를 받았어요!` : '새 소품을 받았어요!') : special ? '숨숨이네 집에 도착했어요' : '숨숨이가 선물을 준비했어요'}</h2>
      <p className="dh-gift__lead">{open ? '숨숨이 꾸미기에서 직접 달아 볼 수 있어요.' : special ? '일곱 번째 도장을 찍은 기념으로 특별한 소품을 준비했어요.' : '함께해 줘서 고마운 마음을 작은 상자에 담았어요.'}</p>
      <button type="button" ref={box} className="dh-giftbox" aria-label="선물 상자 열기" disabled={open} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 220 200" aria-hidden="true">
          <ellipse cx="110" cy="184" rx="78" ry="10" fill="rgb(110 70 50 / .18)"/>
          <g className="dh-tissue"><path d="M52 96q8-34 26-18t22-26q10 24 26 4t22 16 22-14q4 22 8 38z" fill="#fff7ec"/><path d="M64 98q10-26 24-10t20-20q12 20 26 2t22 14l6 14z" fill="#ffe9ef"/></g>
          <rect x="40" y="92" width="140" height="88" rx="10" fill="#f3a9bb"/>
          <g fill="#fff" opacity=".55">{[[62, 114], [86, 140], [150, 120], [136, 160], [64, 164], [176, 150]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4"/>)}</g>
          <rect x="99" y="92" width="22" height="88" fill="#fff3d6"/>
          <path d="M44 172h132" stroke="#fff" strokeOpacity=".6" strokeDasharray="4 5" fill="none"/>
          <g className="dh-lid">
            <rect x="30" y="64" width="160" height="34" rx="9" fill="#f7bccb"/>
            <rect x="99" y="64" width="22" height="34" fill="#fff3d6"/>
            <g className="dh-bow"><ellipse cx="88" cy="56" rx="22" ry="14" transform="rotate(-18 88 56)" fill="#fff3d6" stroke="#ecd9b0"/><ellipse cx="132" cy="56" rx="22" ry="14" transform="rotate(18 132 56)" fill="#fff3d6" stroke="#ecd9b0"/><circle cx="110" cy="62" r="8" fill="#f1dca8"/></g>
          </g>
          <g className="dh-sparkles" fill="#f6d77a"><Star x={46} y={60} s={.9} d={0}/><Star x={176} y={44} s={1.1} d={.15}/><Star x={150} y={22} s={.7} d={.3}/><Star x={70} y={22} s={.8} d={.2}/></g>
        </svg>
      </button>
      {!open && <p className="dh-gift__hint">상자를 눌러 열어 보세요</p>}
      {open && <ul className="dh-cards">
        {items.map((i, n) => <li key={`${i.slot}:${i.id}`} className="dh-card" style={{ animationDelay: `${0.25 + n * 0.18}s` }}>
          <Miniature slot={i.slot} id={i.id} className="dh-card__img"/>
          <small>{i.special ? '특별 보상' : '새 소품'}</small><b>{i.name}</b><span>{i.show}</span><em>{i.meaning}</em>
        </li>)}
      </ul>}
      <div className="dh-gift__actions">
        {open ? <>
          <Button onClick={() => { onClose(true, true); navigate('/closet'); }}>숨숨이 꾸미기</Button>
          <Button variant="secondary" onClick={() => onClose(false, true)}>나중에 할래</Button>
        </> : <Button variant="secondary" onClick={() => onClose(false, false)}>나중에 열어 볼래</Button>}
      </div>
    </div>
  </div>;
}
