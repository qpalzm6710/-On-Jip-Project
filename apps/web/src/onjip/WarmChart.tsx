// 홈의 '오늘의 기온 흐름' 그래프. 서버 예보(forecast.quality === 'valid')의 시간별 기온만 선으로 그린다.
// 높이는 오늘 값들 사이의 상대 비교일 뿐이고 기준선이나 새 숫자를 만들지 않는다. 가장 더운 시간에 점을 찍는다.
import type { ForecastHourOut } from '../contracts';
import { clockShort, halfOf } from '../format';

const W = 320, H = 96, PAD_X = 6, TOP = 12, BOTTOM = 10;
type Pt = { x: number; y: number };

/** 점들을 지나는 부드러운 곡선(Catmull-Rom → 베지어). */
function smooth(p: Pt[]): string {
  if (p.length < 2) return '';
  let d = `M${p[0]!.x},${p[0]!.y}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i]!, b = p[i]!, c = p[i + 1]!, e = p[i + 2] ?? c;
    d += ` C${(b.x + (c.x - a.x) / 6).toFixed(1)},${(b.y + (c.y - a.y) / 6).toFixed(1)} ${(c.x - (e.x - b.x) / 6).toFixed(1)},${(c.y - (e.y - b.y) / 6).toFixed(1)} ${c.x},${c.y}`;
  }
  return d;
}
const hourNum = (iso: string) => { const n = clockShort(iso)?.match(/\d+/)?.[0]; return n ? `${n}시` : ''; };

export function WarmChart({ hours, hot, label, hotLabel }: { hours: ForecastHourOut[]; hot: ForecastHourOut | null; label: string; hotLabel?: string }) {
  if (hours.length < 2) return null;
  const temps = hours.map(h => h.temp_c as number);
  const lo = Math.min(...temps), hi = Math.max(...temps);
  const span = H - TOP - BOTTOM;
  const pts: Pt[] = hours.map((h, i) => ({
    x: PAD_X + (i / (hours.length - 1)) * (W - PAD_X * 2),
    y: TOP + (hi > lo ? (1 - ((h.temp_c as number) - lo) / (hi - lo)) : 0.5) * span,
  }));
  const line = smooth(pts), base = H - BOTTOM;
  const hi_i = hot ? hours.findIndex(h => h.valid_at === hot.valid_at) : -1;
  const m = hi_i >= 0 ? pts[hi_i]! : null;
  return <figure className="wm-chart" role="img" aria-label={label}>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d={line} className="wm-chart__line" fill="none" stroke="#a9bf92" strokeWidth={1.6} strokeLinecap="round"/>
      {m && <>
        <line x1={m.x} x2={m.x} y1={m.y + 6} y2={base} className="wm-chart__guide" stroke="#e6e9d6" strokeDasharray="2 3"/>
        <circle cx={m.x} cy={m.y} r={4.5} className="wm-chart__dot" fill="#d9534f"/>
        {hotLabel && <text x={m.x} y={m.y + 17} textAnchor={m.x < 50 ? 'start' : m.x > W - 50 ? 'end' : 'middle'} className="wm-chart__tx" fill="#d9534f" fontSize={9}>{hotLabel}</text>}
      </>}
    </svg>
    <ol className="wm-chart__x" aria-hidden="true">{hours.map((h, i) => { const shown = (k: number) => k % 2 === 0 || k === hi_i; let prev = i - 1; while (prev >= 0 && !shown(prev)) prev--; return <li key={h.valid_at} className={i === hi_i ? 'is-on' : undefined}>{shown(i) ? `${prev < 0 || halfOf(hours[prev]!.valid_at) !== halfOf(h.valid_at) ? `${halfOf(h.valid_at)} ` : ''}${hourNum(h.valid_at)}` : ''}</li>; })}</ol>
  </figure>;
}
