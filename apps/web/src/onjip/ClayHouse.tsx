// 시온의 집 일러스트: 말랑한 클레이 느낌(베이지 벽, 파란 지붕, 아치 문, 작은 다락 창). 목표 카드의 장식으로 쓴다.
// 순수 SVG. 장식이므로 보조기기에는 숨긴다. 그라데이션 id는 이 컴포넌트 안에서만 쓴다.
export function ClayHouse({ size = 96, className = '' }: { size?: number; className?: string }) {
  const soft = { strokeLinejoin: 'round', strokeWidth: 4 } as const; // 같은 색 테두리로 모서리를 둥글게 만든다
  return <svg className={`clay ${className}`.trim()} width={size} height={Math.round(size * 0.92)} viewBox="0 0 120 110" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="clay-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6e4c0"/><stop offset="1" stopColor="#ebcd9a"/></linearGradient>
      <linearGradient id="clay-side" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f0d6a6"/><stop offset="1" stopColor="#e2bf88"/></linearGradient>
      <linearGradient id="clay-roof" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stopColor="#7d9fc2"/><stop offset="1" stopColor="#5d82a8"/></linearGradient>
      <linearGradient id="clay-door" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c58a5a"/><stop offset="1" stopColor="#a8703f"/></linearGradient>
    </defs>
    <ellipse cx="62" cy="103" rx="46" ry="5.5" fill="#1b2a44" opacity="0.14"/>
    {/* 오른쪽 벽(창) */}
    <polygon points="64,64 104,55 104,94 64,102" fill="url(#clay-side)" stroke="#ecd09d" {...soft}/>
    <rect x="80" y="66" width="18" height="18" rx="4" fill="#f4e2bd" stroke="#f4e2bd" strokeWidth="3"/>
    <rect x="83" y="69" width="12" height="12" rx="2" fill="#a9cbe6" stroke="#5d82a8" strokeWidth="2"/>
    <path d="M89 69 V81 M83 75 H95" stroke="#5d82a8" strokeWidth="1.6"/>
    {/* 앞 박공벽 */}
    <polygon points="14,98 14,66 38,28 64,64 64,102" fill="url(#clay-wall)" stroke="#f1d9ae" {...soft}/>
    {/* 문과 창 */}
    <path d="M36 99 V80 a8 8 0 0 1 16 0 V99 Z" fill="url(#clay-door)" stroke="#b27a4e" strokeWidth="2" strokeLinejoin="round"/>
    <circle cx="49" cy="90" r="1.8" fill="#5d82a8"/>
    <path d="M22 66 a6.5 7 0 0 1 13 0 V74 H22 Z" fill="#a9cbe6" stroke="#5d82a8" strokeWidth="3" strokeLinejoin="round"/>
    <rect x="20" y="75" width="17" height="3.5" rx="1.75" fill="#5d82a8"/>
    {/* 지붕: 박공 가장자리 + 뒤로 이어지는 지붕판 */}
    <polygon points="38,20 96,34 108,56 64,64" fill="url(#clay-roof)" stroke="#6f93b6" {...soft}/>
    <polyline points="9,68 38,22 68,66" fill="none" stroke="#5d82a8" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/>
    {/* 다락 창 */}
    <rect x="68" y="34" width="20" height="18" rx="5" fill="#f4e2bd" stroke="#f4e2bd" strokeWidth="3"/>
    <path d="M73 50 V43 a5 5 0 0 1 10 0 V50 Z" fill="#a9cbe6" stroke="#5d82a8" strokeWidth="2.4" strokeLinejoin="round"/>
    <path d="M64 33 q10 -4 22 0" fill="none" stroke="#4f7396" strokeWidth="4.5" strokeLinecap="round"/>
  </svg>;
}
