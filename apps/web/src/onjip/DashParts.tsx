// 새 디자인(대시보드)에서 쓰는 작은 부품: 온도 다이얼, 바깥·집 안 비교 줄.
// 값은 호출하는 쪽이 서버 응답(또는 데모 예시)에서 가져온 것만 넘긴다. 이 파일은 숫자를 만들지 않는다.
import { degrees } from '../format';
import { oj } from './copy';

const TICKS = 45;

/** 눈금 다이얼. value가 [min,max] 안 어디쯤인지로 진한 눈금 하나를 정한다. value가 없으면 빈 다이얼. */
export function Dial({ value, min, max, hint }: { value: number | null; min: number | null; max: number | null; hint: string }) {
  const cx = 120, cy = 104;
  const frac = value !== null && min !== null && max !== null && max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : value !== null ? 0.5 : null;
  const cur = frac === null ? -1 : Math.round(frac * TICKS);
  const ticks = Array.from({ length: TICKS + 1 }, (_, i) => {
    const a = ((135 + i * 6) * Math.PI) / 180, big = i % 5 === 0, r2 = big ? 84 : 89;
    return { i, x1: cx + 96 * Math.cos(a), y1: cy + 96 * Math.sin(a), x2: cx + r2 * Math.cos(a), y2: cy + r2 * Math.sin(a), cur: i === cur };
  });
  return <svg className="dial" width="100%" viewBox="0 0 240 190" role="img" aria-label={`${oj.dash.dialLabel} ${value !== null ? degrees(value) : oj.dash.pending}`}>
    <circle cx={cx} cy={cy} r="68" fill="var(--dash-surface-2)" stroke="var(--dash-line)" strokeWidth="2" strokeDasharray={value === null ? '4 6' : undefined}/>
    {ticks.map(t => <line key={t.i} x1={t.x1.toFixed(1)} y1={t.y1.toFixed(1)} x2={t.x2.toFixed(1)} y2={t.y2.toFixed(1)} stroke={t.cur ? 'var(--dash-navy)' : 'var(--dash-tick)'} strokeWidth={t.cur ? 3.6 : 1.8} strokeLinecap="round"/>)}
    <text x={cx} y="108" textAnchor="middle" fontSize="42" fill="var(--dash-text)">{value !== null ? degrees(value) : '–'}</text>
    <text x={cx} y="130" textAnchor="middle" fontSize="12" fill="var(--dash-sub)">{hint}</text>
    {value !== null && min !== null && max !== null && max > min && <>
      <text x="34" y="184" fontSize="12" fill="var(--dash-sub)">{degrees(min)}</text>
      <text x="190" y="184" fontSize="12" fill="var(--dash-sub)">{degrees(max)}</text>
    </>}
  </svg>;
}

/** 바깥과 집 안 온도를 한 줄 위의 점 두 개로 견준다. 둘 다 값이 있을 때만 그린다. */
export function CompareBar({ outdoor, indoor }: { outdoor: number; indoor: number }) {
  const lo = Math.min(outdoor, indoor) - 3, hi = Math.max(outdoor, indoor) + 3;
  const pos = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const a = pos(outdoor), b = pos(indoor);
  const close = Math.abs(a - b) < 30; // 두 점이 가까우면 낮은 쪽 이름표는 왼쪽으로, 높은 쪽은 오른쪽으로 갈라 겹치지 않게 한다
  const label = (name: string, v: number, p: number, lower: boolean) => <span className="cmp__x" style={{ left: `clamp(36px, ${p}%, calc(100% - 36px))`, transform: close ? (lower ? 'translateX(-90%)' : 'translateX(-10%)') : 'translateX(-50%)' }}>{name} {degrees(v)}</span>;
  return <div className="cmp" role="img" aria-label={`${oj.dash.outdoorShort} ${degrees(outdoor)}, ${oj.dash.indoorShort} ${degrees(indoor)}`}>
    <span className="cmp__track"/><span className="cmp__seg" style={{ left: `${Math.min(a, b)}%`, width: `${Math.abs(a - b)}%` }}/>
    <span className="cmp__dot cmp__dot--out" style={{ left: `${a}%` }}/><span className="cmp__dot cmp__dot--in" style={{ left: `${b}%` }}/>
    {label(oj.dash.outdoorShort, outdoor, a, outdoor <= indoor)}{label(oj.dash.indoorShort, indoor, b, indoor < outdoor)}
  </div>;
}
