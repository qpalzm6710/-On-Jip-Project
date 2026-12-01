// 숨숨이네 집으로 가는 7일 출석 여정. 길을 그리지 않고, 같은 모양의 도장 7개가 이어진 깔끔한 도장판으로 보여 준다.
// 도장의 틀(눈금 테두리 + 안쪽 고리)은 모두 같고, 가운데 그림만 걸음마다 바뀐다: 발자국 → 나뭇잎 → 창문 → 우편함 → 문 → 지붕 → 숨숨이네 집.
// 이 파일은 그리기만 한다. 몇 칸을 채웠는지, 오늘이 어디인지는 GardenPage 가 출석 기록으로 정해서 넘긴다.
import type { ReactNode } from 'react';

export type StampState = 'done' | 'today' | 'future';
export type StampDef = { id: string; name: string; symbol: ReactNode };

/** 안쪽 그림(−14~14 안). 선 그림으로 통일하고, 눈·점만 채운다. */
export const STAMPS: StampDef[] = [
  { id: 'step', name: '발자국', symbol: <g><ellipse cx="-4.5" cy="4.5" rx="3.2" ry="5" transform="rotate(-10 -4.5 4.5)"/><ellipse cx="5" cy="-2.5" rx="3.2" ry="5" transform="rotate(10 5 -2.5)"/><g className="sj-fill"><circle cx="-7.2" cy="-2.6" r="1"/><circle cx="-4.8" cy="-3.6" r="1"/><circle cx="-2.4" cy="-2.8" r="1"/><circle cx="2.4" cy="-10" r="1"/><circle cx="4.8" cy="-11" r="1"/><circle cx="7.2" cy="-10.2" r="1"/></g></g> },
  { id: 'leaf', name: '나뭇잎', symbol: <g><path d="M-8 9C-10 -2-2 -10 9 -10C10 1 3 9-8 9Z"/><path d="M-8 9L4 -4"/></g> },
  { id: 'window', name: '창문', symbol: <g><rect x="-9" y="-9" width="18" height="18" rx="3"/><path d="M0 -9V9M-9 0H9"/><path d="M-11 11H11"/></g> },
  { id: 'mailbox', name: '우편함', symbol: <g><path d="M-9 4V-3a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v7Z"/><path d="M-4 -1H4"/><path d="M0 4V11"/><path d="M9 -3V-10H13V-6H9"/></g> },
  { id: 'door', name: '작은 문', symbol: <g><path d="M-6.5 10V-3a6.5 6.5 0 0 1 13 0V10Z"/><path d="M-11 10H11"/><circle className="sj-fill" cx="3" cy="4" r="1.2"/></g> },
  { id: 'roof', name: '지붕', symbol: <g><path d="M-12 2L0 -10L12 2"/><path d="M5.5 -4.5V-10H9V-1"/><path d="M-8 1V10H8V1"/></g> },
  { id: 'home', name: '숨숨이네 집', symbol: <g><path d="M-12 -1L0 -12L12 -1"/><path d="M-8 -3V10H8V-3"/><g className="sj-fill"><circle cx="-3" cy="1" r="1.1"/><circle cx="3" cy="1" r="1.1"/></g><path d="M-3 5Q0 8 3 5"/></g> },
];

/** 도장 하나. 틀과 색은 상태(찍힘·오늘·아직)만 다르다. */
export function Stamp({ def, state, fresh }: { def: StampDef; state: StampState; fresh?: boolean }) {
  return <svg className={`sj-stamp sj-stamp--${state}${fresh ? ' is-new' : ''}`} viewBox="-36 -36 72 72" aria-hidden="true" focusable="false">
    <circle className="sj-stamp__face" r="31"/>
    <circle className="sj-stamp__tick" r="31.5"/>
    <circle className="sj-stamp__ring" r="25"/>
    <g className="sj-stamp__art" transform="scale(1.1)">{def.symbol}</g>
  </svg>;
}

/** 도장 7개의 자리(열, 줄). 앞 4개는 왼쪽에서 오른쪽, 나머지 3개는 아래 줄에서 오른쪽에서 왼쪽으로 돌아 들어간다. */
export const SPOTS: { col: number; row: number; link: 'r' | 'l' | 'd' | null }[] = [
  { col: 1, row: 1, link: 'r' }, { col: 2, row: 1, link: 'r' }, { col: 3, row: 1, link: 'r' }, { col: 4, row: 1, link: 'd' },
  { col: 4, row: 2, link: 'l' }, { col: 3, row: 2, link: 'l' }, { col: 2, row: 2, link: null },
];

export function StampPath({ filled, doneToday, dates, fresh }: { filled: number; doneToday: boolean; dates: string[]; fresh: number | null }) {
  const stateOf = (i: number): StampState => i < filled ? 'done' : i === filled && !doneToday ? 'today' : 'future';
  return <ol className="sj-path" aria-label="7일 출석 도장">
    {STAMPS.map((def, i) => {
      const st = stateOf(i), sp = SPOTS[i];
      const sub = st === 'done' ? (i === filled - 1 && doneToday ? '오늘' : dates[i] ?? '완료') : st === 'today' ? '오늘' : '미방문';
      const linkDone = sp.link && i + 1 < filled;
      return <li key={def.id} className="sj-cell" data-stamp={i + 1} data-state={st} aria-current={st === 'today' ? 'step' : undefined}
        style={{ gridColumn: sp.col, gridRow: sp.row }} aria-label={`${i + 1}일차 ${def.name}, ${st === 'done' ? '도장 찍힘' : st === 'today' ? '오늘 찍을 차례' : '아직'}`}>
        {sp.link && <i className={`sj-link sj-link--${sp.link}${linkDone ? ' is-done' : ''}`} aria-hidden="true"/>}
        <Stamp def={def} state={st} fresh={fresh === i}/>
        <b className="sj-cell__day">{i + 1}일차</b>
        <span className="sj-cell__sub">{sub}</span>
      </li>;
    })}
  </ol>;
}

/** 선물 상자(눌러서 열 수 있다). 출석으로 새 소품을 받았을 때 길 끝에 놓인다. */
export function GiftIcon() {
  return <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" className="sj-gift__svg">
    <rect x="7" y="21" width="34" height="21" rx="3.5" fill="#f3c9d2" stroke="#b9677a" strokeWidth="2"/>
    <rect x="5" y="14" width="38" height="9" rx="3.5" fill="#f9dce2" stroke="#b9677a" strokeWidth="2"/>
    <path d="M24 14V42" stroke="#b9677a" strokeWidth="2"/>
    <path d="M24 14C19 14 14 11 16 8C18 5 23 9 24 14ZM24 14C29 14 34 11 32 8C30 5 25 9 24 14Z" fill="#fff" stroke="#b9677a" strokeWidth="2" strokeLinejoin="round"/>
  </svg>;
}
