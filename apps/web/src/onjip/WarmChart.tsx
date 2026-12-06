// 홈의 '오늘의 바깥 기온 변화' 그래프. 서버 예보(forecast.quality === 'valid')의 시간별 기온만 선으로 그린다.
// 세로축(기온 ℃)은 5도 간격 눈금, 가로축(시간)은 24시간제로 보여 주고, 가장 더운 시간은 빨강, 지금 시각은 파랑 점으로 표시한다.
// 눈금은 오늘 값의 범위를 감싸는 5의 배수일 뿐 새 기준선이 아니다.
import type { ForecastHourOut } from '../contracts';

const W = 340, H = 232, PL = 40, PR = 14, TOP = 40, PB = 182;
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
const hour24 = (iso: string) => `${Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hour12: false }).format(new Date(iso)))}시`;

export function WarmChart({ hours, hot, label, nowIso, nowLabel }: { hours: ForecastHourOut[]; hot: ForecastHourOut | null; label: string; nowIso?: string; nowLabel?: string }) {
  if (hours.length < 2) return null;
  const temps = hours.map(h => h.temp_c as number);
  const lo = Math.min(...temps), hi = Math.max(...temps);
  const yMin = Math.floor((lo - 2) / 5) * 5, yMax = Math.ceil((hi + 1) / 5) * 5;
  const ticks: number[] = [];
  for (let v = yMin; v <= yMax; v += 5) ticks.push(v);
  const yOf = (v: number) => TOP + (1 - (v - yMin) / (yMax - yMin)) * (PB - TOP);
  const pts: Pt[] = hours.map((h, i) => ({ x: PL + (i / (hours.length - 1)) * (W - PL - PR), y: yOf(h.temp_c as number) }));
  const line = smooth(pts);
  const hi_i = hot ? hours.findIndex(h => h.valid_at === hot.valid_at) : -1;
  const m = hi_i >= 0 ? pts[hi_i]! : null;
  // 지금 시각: 예보 시간 사이를 비례해 점을 놓는다(첫 시각보다 이르면 맨 앞, 마지막보다 늦으면 맨 뒤).
  const t = hours.map(h => new Date(h.valid_at).getTime()), now = nowIso ? new Date(nowIso).getTime() : NaN;
  let cur: Pt | null = null;
  if (Number.isFinite(now)) {
    if (now <= t[0]!) cur = pts[0]!;
    else if (now >= t[t.length - 1]!) cur = pts[pts.length - 1]!;
    else { const k = t.findIndex((v, i) => i < t.length - 1 && now >= v && now < t[i + 1]!); const f = (now - t[k]!) / (t[k + 1]! - t[k]!); cur = { x: pts[k]!.x + (pts[k + 1]!.x - pts[k]!.x) * f, y: pts[k]!.y + (pts[k + 1]!.y - pts[k]!.y) * f }; }
  }
  const sameAsHot = !!(cur && m && Math.abs(cur.x - m.x) < 26);
  return <figure className="wm-chart" role="img" aria-label={label}>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <text x={0} y={14} className="wm-chart__ax wm-chart__ax--t">기온(°C)</text>
      {ticks.map(v => <g key={v}>
        <line x1={PL} x2={W - PR} y1={yOf(v)} y2={yOf(v)} className="wm-chart__grid" stroke="#e3e5dc" strokeDasharray="4 4"/>
        <text x={PL - 8} y={yOf(v) + 4} textAnchor="end" className="wm-chart__ax">{v}°</text>
      </g>)}
      <path d={line} className="wm-chart__line" fill="none" stroke="#a9bf92" strokeWidth={3.2} strokeLinecap="round"/>
      {m && <>
        <circle cx={m.x} cy={m.y} r={7} className="wm-chart__dot" fill="#d9534f"/>
        {hot && <text x={m.x} y={m.y - 14} textAnchor={m.x > W - 40 ? 'end' : 'middle'} className="wm-chart__tx" fill="#d9534f">{Math.round(hot.temp_c as number)}℃</text>}
      </>}
      {cur && <>
        <circle cx={cur.x} cy={cur.y} r={7} className="wm-chart__dot wm-chart__dot--now" fill="#3b82c4"/>
        {nowLabel && <text x={cur.x - (sameAsHot ? 18 : 0)} y={cur.y - 14} textAnchor={cur.x < PL + 14 ? 'start' : 'middle'} className="wm-chart__tx wm-chart__tx--now" fill="#3b82c4">{nowLabel}</text>}
      </>}
      {hours.map((h, i) => (i % 2 === 0 || i === hi_i) && <text key={h.valid_at} x={pts[i]!.x} y={PB + 22} textAnchor="middle" className={`wm-chart__ax wm-chart__ax--x${i === hi_i ? ' is-on' : ''}`}>{hour24(h.valid_at)}</text>)}
      <text x={W - PR} y={H - 2} textAnchor="end" className="wm-chart__ax wm-chart__ax--t">시간</text>
    </svg>
  </figure>;
}
