// 광택 있는 입체풍 날씨 아이콘(순수 SVG). 그라데이션은 앱 맨 위에 한 번 깔리는 <WeatherDefs/>를 참조한다.
// 아이콘은 장식이다. 상태는 항상 글로도 적혀 있다.
export type WeatherKind = 'sun' | 'part' | 'cloud' | 'rain' | 'wind' | 'moon';

export function WeatherDefs() {
  return <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false"><defs>
    <linearGradient id="wx-cloud" x1="0" y1="0" x2="0.2" y2="1"><stop offset="0" stopColor="#fff"/><stop offset="0.6" stopColor="#e8eefc"/><stop offset="1" stopColor="#c4cdf0"/></linearGradient>
    <radialGradient id="wx-sun" cx="0.38" cy="0.32" r="0.8"><stop offset="0" stopColor="#ffec8a"/><stop offset="0.6" stopColor="#ffb43a"/><stop offset="1" stopColor="#f58a20"/></radialGradient>
    <radialGradient id="wx-glow"><stop offset="0" stopColor="#ffd25a" stopOpacity="0.6"/><stop offset="1" stopColor="#ffd25a" stopOpacity="0"/></radialGradient>
    <linearGradient id="wx-drop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d4eeff"/><stop offset="1" stopColor="#6fb0ee"/></linearGradient>
    <linearGradient id="wx-moon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff6cf"/><stop offset="1" stopColor="#f1c867"/></linearGradient>
    <linearGradient id="wx-wind" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stopColor="#dbe6fb"/><stop offset="1" stopColor="#8fa6dc"/></linearGradient>
  </defs></svg>;
}

const CL = 'M34 78 Q6 78 6 54 Q6 32 30 32 Q36 6 66 6 Q96 6 102 34 Q132 34 132 56 Q132 78 104 78 Z';
const Cloud = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => <g transform={`translate(${x} ${y}) scale(${s})`}>
  <path d={CL} transform="translate(0 8)" fill="#7e8fd8" fillOpacity="0.5"/><path d={CL} fill="url(#wx-cloud)"/>
  <path d="M28 40 Q38 18 68 14" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeOpacity="0.95"/>
</g>;
const Drop = ({ x, y }: { x: number; y: number }) => <path transform={`translate(${x} ${y})`} d="M8 0 Q16 12 16 17 A8 8 0 0 1 0 17 Q0 12 8 0Z" fill="url(#wx-drop)" stroke="#fff" strokeOpacity="0.8"/>;

export function WeatherIcon({ kind, size = 96, className = '' }: { kind: WeatherKind; size?: number; className?: string }) {
  return <svg className={`wx ${className}`.trim()} width={size} height={Math.round(size * 0.78)} viewBox="0 0 150 117" aria-hidden="true" focusable="false">
    {kind === 'sun' && <><circle cx="75" cy="58" r="52" fill="url(#wx-glow)"/><circle cx="75" cy="58" r="30" fill="url(#wx-sun)"/></>}
    {kind === 'part' && <><circle cx="104" cy="40" r="50" fill="url(#wx-glow)"/><circle cx="104" cy="38" r="26" fill="url(#wx-sun)"/><Cloud x={6} y={26}/></>}
    {kind === 'cloud' && <Cloud x={8} y={18} s={1.04}/>}
    {kind === 'rain' && <><Cloud x={8} y={6}/><Drop x={40} y={92}/><Drop x={70} y={98}/><Drop x={100} y={92}/></>}
    {kind === 'wind' && <g fill="none" stroke="url(#wx-wind)" strokeWidth="11" strokeLinecap="round"><path d="M16 44 H86 Q108 44 108 28 Q108 16 92 16"/><path d="M16 68 H112 Q132 68 132 84 Q132 98 114 98"/><path d="M16 92 H66"/></g>}
    {kind === 'moon' && <><circle cx="75" cy="58" r="44" fill="url(#wx-glow)" opacity="0.4"/><path d="M88 16 A44 44 0 1 0 124 76 A36 36 0 0 1 88 16Z" fill="url(#wx-moon)"/><circle cx="116" cy="30" r="3" fill="#fff"/><circle cx="126" cy="52" r="2" fill="#fff"/></>}
  </svg>;
}
