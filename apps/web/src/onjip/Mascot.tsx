// 온이: 집 모양 캐릭터. 상태(Mood)마다 표정·색·작은 장식이 바뀐다. 순수 SVG라 용량이 작고, 움직임은 CSS(prefers-reduced-motion이면 멈춤).
// 위험 안내(warning)에서는 웃지 않는다. 캐릭터는 장식이며, 안내 문구는 항상 글로 따로 있다.
import type { ReactNode } from 'react';
import type { Mood } from './mood';
import { oj } from './copy';

const INK = '#1f4d3a';
const LINE = { fill: 'none', stroke: INK, strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

type Look = { body: string; roof: string; face: ReactNode; extra: ReactNode };

const LOOKS: Record<Mood, Look> = {
  cool: {
    body: '#e6eddc', roof: INK,
    face: <>
      <path d="M-20 17 Q-14 9 -8 17 M8 17 Q14 9 20 17" {...LINE}/>
      <path d="M-7 27 Q0 35 7 27" {...LINE}/>
      <circle cx="-27" cy="27" r="5" fill="#f4b6a0" opacity="0.8"/><circle cx="27" cy="27" r="5" fill="#f4b6a0" opacity="0.8"/>
    </>,
    extra: <path className="mascot__twinkle" d="M-70 -30 v12 M-76 -24 h12" stroke="#7cc4e8" strokeWidth="2.5" strokeLinecap="round"/>,
  },
  warm: {
    body: '#fbe6d2', roof: '#d9772e',
    face: <>
      <circle cx="-14" cy="16" r="3.4" fill={INK}/><circle cx="14" cy="16" r="3.4" fill={INK}/>
      <path d="M-6 31 Q0 26 6 31" {...LINE}/>
      <circle cx="-27" cy="27" r="5" fill="#ee8a5c" opacity="0.8"/><circle cx="27" cy="27" r="5" fill="#ee8a5c" opacity="0.8"/>
    </>,
    extra: <>
      <path className="mascot__drip" d="M-60 6 Q-54 -4 -60 -12 Q-66 -4 -60 6Z" fill="#7cc4e8"/>
      <path className="mascot__drip mascot__drip--b" d="M62 -22 Q67 -30 62 -38 Q57 -30 62 -22Z" fill="#7cc4e8"/>
    </>,
  },
  warning: {
    body: '#f6cdb8', roof: '#c4551b',
    face: <>
      <path d="M-21 10 L-10 16 L-21 22 M21 10 L10 16 L21 22" {...LINE}/>
      <path d="M-9 31 Q-4.5 26 0 31 Q4.5 36 9 31" {...LINE}/>
    </>,
    extra: <>
      <path className="mascot__wave" d="M-16 -62 q-5 -6 0 -12 q5 -6 0 -12 M8 -62 q-5 -6 0 -12 q5 -6 0 -12" fill="none" stroke="#c4551b" strokeWidth="2.5" strokeLinecap="round"/>
      <path className="mascot__drip" d="M60 -6 Q66 -16 60 -24 Q54 -16 60 -6Z" fill="#7cc4e8"/>
    </>,
  },
  breeze: {
    body: '#e1f0f1', roof: '#2f7f8a',
    face: <>
      <path d="M-20 17 Q-14 9 -8 17 M8 17 Q14 9 20 17" {...LINE}/>
      <circle cx="0" cy="29" r="4" {...LINE}/>
    </>,
    extra: <>
      <path className="mascot__wind" d="M-92 4 H-62 M-84 16 H-60 q8 0 8 8 M-90 28 H-66" fill="none" stroke="#2f7f8a" strokeWidth="2.5" strokeLinecap="round"/>
      <path className="mascot__wind mascot__wind--b" d="M62 18 H90 M66 30 H84" fill="none" stroke="#2f7f8a" strokeWidth="2.5" strokeLinecap="round"/>
    </>,
  },
  night: {
    body: '#dfe3f2', roof: '#3b4470',
    face: <>
      <path d="M-20 13 Q-14 20 -8 13 M8 13 Q14 20 20 13" {...LINE}/>
      <path d="M-4 29 Q0 32 4 29" {...LINE}/>
    </>,
    extra: <>
      <path d="M-62 -42 a12 12 0 1 0 8 20 a9 9 0 1 1 -8 -20Z" fill="#f3d77a" stroke={INK} strokeWidth="1"/>
      <text className="mascot__z" x="58" y="-34" fontSize="14" fill={INK}>z</text>
      <text className="mascot__z mascot__z--b" x="68" y="-50" fontSize="18" fill={INK}>Z</text>
    </>,
  },
  wait: {
    body: '#f0eadb', roof: '#8a8f7a',
    face: <>
      <circle cx="-14" cy="16" r="3.4" fill={INK}/><circle cx="14" cy="16" r="3.4" fill={INK}/>
      <path d="M-5 30 H5" {...LINE}/>
    </>,
    extra: <g className="mascot__ask">
      <path d="M-6 -80 Q-6 -90 1 -90 Q8 -90 8 -83 Q8 -78 1 -75 V-70" {...LINE}/>
      <circle cx="1" cy="-63" r="2" fill={INK}/>
    </g>,
  },
};

/** 집 캐릭터. `size`는 가로 px. 보조기기에는 상태 설명을 읽어 주고, `decorative`이면 숨긴다. */
export function Mascot({ mood, size = 112, decorative = false, className = '' }: { mood: Mood; size?: number; decorative?: boolean; className?: string }) {
  const l = LOOKS[mood];
  return <svg className={`mascot mascot--${mood} ${className}`.trim()} width={size} height={size * 0.83} viewBox="-96 -96 192 160"
    role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : oj.mascot.label[mood]} aria-hidden={decorative || undefined}>
    <g className="mascot__bob">
      <rect x="22" y="-48" width="12" height="22" rx="2" fill={l.roof} stroke={INK} strokeWidth="1.5"/>
      <rect x="-42" y="-10" width="84" height="58" rx="12" fill={l.body} stroke={INK} strokeWidth="1.5"/>
      <path d="M-56 -6 L0 -54 L56 -6 Z" fill={l.roof} stroke={INK} strokeWidth="1.5" strokeLinejoin="round"/>
      {l.face}
    </g>
    {l.extra}
  </svg>;
}
