// 홈의 '오늘의 기온 흐름' 그래프. 서버 예보(forecast.quality === 'valid')의 시간별 기온만 선으로 그린다.
// - 가로는 실제 시각 비례. 높이는 오늘 값들 사이의 상대 비교일 뿐이고 기준선이나 새 숫자를 만들지 않는다.
// - 세로 점선 "지금" = 서버가 이 화면을 만든 시각. 점 "가장 더움" = 예보 기온 최댓값.
// - 연한 초록 띠 = 지금 안내(권고)가 유효한 시간(recommendation 생성~valid_until). 권장 행동 시각을 새로 정하는 것이 아니다.
import type { ForecastHourOut } from '../contracts';
import { clockShort } from '../format';

const W = 320, H = 104, PAD_X = 8, TOP = 22, BOTTOM = 8;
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

export type ChartProps = { hours: ForecastHourOut[]; hot: ForecastHourOut | null; nowIso: string; validFrom?: string | null; validUntil?: string | null; label: string; hotLabel: string; nowLabel: string };

export function WarmChart({ hours, hot, nowIso, validFrom, validUntil, label, hotLabel, nowLabel }: ChartProps) {
  if (hours.length < 2) return null;
  const ts = hours.map(h => Date.parse(h.valid_at));
  const t0 = ts[0]!, t1 = ts[ts.length - 1]!;
  const xOf = (t: number) => PAD_X + ((Math.min(Math.max(t, t0), t1) - t0) / (t1 - t0 || 1)) * (W - PAD_X * 2);
  const temps = hours.map(h => h.temp_c as number);
  const lo = Math.min(...temps), hi = Math.max(...temps);
  const span = H - TOP - BOTTOM;
  const pts: Pt[] = hours.map((h, i) => ({ x: xOf(ts[i]!), y: TOP + (hi > lo ? 1 - ((h.temp_c as number) - lo) / (hi - lo) : 0.5) * span }));
  const base = H - BOTTOM;
  const now = Date.parse(nowIso);
  const showNow = Number.isFinite(now) && now <= t1;
  const nowX = xOf(now);
  const vf = validFrom ? Date.parse(validFrom) : NaN, vu = validUntil ? Date.parse(validUntil) : NaN;
  const band = Number.isFinite(vf) && Number.isFinite(vu) && vu > t0 && vf < t1 ? { x1: xOf(vf), x2: xOf(vu) } : null;
  const hotIdx = hot ? hours.findIndex(h => h.valid_at === hot.valid_at) : -1;
  const m = hotIdx >= 0 ? pts[hotIdx]! : null;
  // 눈금: 두 시간마다. 오전·오후는 처음과 바뀔 때만 붙인다.
  let prevHalf = '';
  const ticks = hours.map((h, i) => ({ h, i })).filter(({ i }) => i % 2 === 0).map(({ h, i }) => {
    const t = (clockShort(h.valid_at) ?? '').replace(/시$/, '');
    const half = t.slice(0, 2); const n = t.replace(/^오[전후] /, '');
    const text = half !== prevHalf ? `${half} ${n}` : n; prevHalf = half;
    return { key: h.valid_at, text, left: (pts[i]!.x / W) * 100, hot: i === hotIdx };
  });
  const labelAnchor = (x: number) => (x < 50 ? 'start' : x > W - 50 ? 'end' : 'middle');
  return <figure className="wm-chart" role="img" aria-label={label}>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {band && <rect x={band.x1} y={TOP - 6} width={Math.max(band.x2 - band.x1, 2)} height={base - TOP + 6} className="wm-chart__band"/>}
      <path d={smooth(pts)} className="wm-chart__line"/>
      {showNow && <>
        <line x1={nowX} x2={nowX} y1={TOP - 6} y2={base} className="wm-chart__now"/>
        <text x={nowX + (nowX > W - 40 ? -4 : 4)} y={TOP - 9} textAnchor={nowX > W - 40 ? 'end' : 'start'} className="wm-chart__tx">{nowLabel}</text>
      </>}
      {m && <>
        <circle cx={m.x} cy={m.y} r={4} className="wm-chart__dot"/>
        <text x={m.x} y={m.y + 15} textAnchor={labelAnchor(m.x)} className="wm-chart__tx wm-chart__tx--hot">{hotLabel}</text>
      </>}
    </svg>
    <ol className="wm-chart__x" aria-hidden="true">{ticks.map(t => <li key={t.key} style={{ left: `${t.left}%` }} className={t.hot ? 'is-on' : undefined}>{t.text}</li>)}</ol>
  </figure>;
}
