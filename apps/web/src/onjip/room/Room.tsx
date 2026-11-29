// 숨숨이의 방. 하나의 방을 계속 보여 주고, 대화가 진행될수록 물건이 하나씩 나타난다. 그림은 모두 SVG로 직접 그렸다(외부 이미지 없음).
// 색은 room.css의 --rm-* 변수. 창밖 하늘·햇빛은 부모(.rm)의 data-sun 값으로 바뀐다. 물건이 나타나는 시점은 scenario.ts 의 show 에 있다.
import type { ObjectKey } from './scenario';

const on = (objects: Set<ObjectKey>, k: ObjectKey) => (objects.has(k) ? 'rm-obj is-on' : 'rm-obj');

export function Room({ objects }: { objects: Set<ObjectKey> }) {
  return <svg className="rm-room" viewBox="0 0 400 340" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="rm-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--rm-sky1)"/><stop offset="1" stopColor="var(--rm-sky2)"/></linearGradient>
      <radialGradient id="rm-glow"><stop offset="0" stopColor="var(--rm-sun)" stopOpacity=".95"/><stop offset="1" stopColor="var(--rm-sun)" stopOpacity="0"/></radialGradient>
      <linearGradient id="rm-beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--rm-beam)" stopOpacity=".55"/><stop offset="1" stopColor="var(--rm-beam)" stopOpacity="0"/></linearGradient>
    </defs>
    {/* 벽 · 걸레받이 · 기둥 */}
    <rect x="-600" y="-600" width="1600" height="836" fill="var(--rm-wall)"/>
    <rect x="-600" y="176" width="1600" height="60" fill="var(--rm-wall2)"/>
    <rect x="-600" y="172" width="1600" height="6" fill="var(--rm-wood)"/>
    <rect x="0" width="12" height="236" fill="var(--rm-wood)"/><rect x="388" width="12" height="236" fill="var(--rm-wood)"/>
    <rect x="214" width="8" height="236" fill="var(--rm-wood2)" opacity=".5"/>
    {/* 바닥 */}
    <rect x="-600" y="236" width="1600" height="500" fill="var(--rm-floor)"/>
    <g stroke="var(--rm-floor2)" strokeWidth="1.2" opacity=".7">{[262, 290, 320].map(y => <line key={y} x1="-600" x2="1000" y1={y} y2={y}/>)}</g>
    <ellipse cx="196" cy="296" rx="150" ry="30" fill="var(--rm-rug)"/>
    <ellipse cx="196" cy="296" rx="128" ry="23" fill="none" stroke="var(--rm-rug2)" strokeWidth="2" strokeDasharray="3 5"/>

    {/* 창문: 하늘과 해 */}
    <g className="rm-window">
      <rect x="34" y="44" width="100" height="112" rx="4" fill="var(--rm-wood2)"/>
      <rect x="42" y="52" width="84" height="96" fill="url(#rm-sky)"/>
      <circle className="rm-sun-glow" cx="84" cy="80" r="34" fill="url(#rm-glow)"/>
      <circle className="rm-sun" cx="84" cy="80" r="11" fill="var(--rm-sun)"/>
      <ellipse cx="62" cy="116" rx="16" ry="6" fill="#fff" opacity=".8"/><ellipse cx="74" cy="112" rx="12" ry="6" fill="#fff" opacity=".8"/>
      <rect x="82" y="52" width="4" height="96" fill="var(--rm-wood2)"/><rect x="42" y="98" width="84" height="4" fill="var(--rm-wood2)"/>
      <path d="M30 40 H56 L50 156 H30 Z" fill="var(--rm-curtain)" opacity=".9"/><path d="M138 40 H112 L118 156 H138 Z" fill="var(--rm-curtain)" opacity=".9"/>
    </g>
    {/* 창문으로 들어온 햇빛(방향에 따라 기울기·색이 달라진다) */}
    <polygon className="rm-beam" points="44,148 126,148 252,322 74,322" fill="url(#rm-beam)"/>

    {/* 벽 선반과 병 */}
    <g>
      <rect x="150" y="86" width="104" height="6" rx="2" fill="var(--rm-wood2)"/>
      <rect x="160" y="64" width="16" height="22" rx="4" fill="#d9894f"/><rect x="180" y="68" width="14" height="18" rx="4" fill="#e3a24f"/><rect x="198" y="62" width="18" height="24" rx="4" fill="#c9774a"/>
      <rect x="164" y="60" width="8" height="5" fill="#8a5a3a"/><rect x="201" y="58" width="12" height="5" fill="#8a5a3a"/>
      <path d="M226 86 q10 -22 20 0 z" fill="var(--rm-leaf)"/>
    </g>
    {/* 키 작은 화분 */}
    <g>
      <path d="M22 262 h28 l-4 -26 h-20 z" fill="#c9774a"/>
      <path d="M36 238 C26 214 22 206 18 196 C30 200 34 214 36 238 Z M36 238 C40 212 48 202 56 198 C52 214 44 226 36 238 Z M36 240 C34 218 36 206 38 192 C44 208 42 226 36 240 Z" fill="var(--rm-leaf)"/>
    </g>
    {/* 작은 상 위의 컵 */}
    <g>
      <rect x="262" y="270" width="92" height="9" rx="3" fill="var(--rm-wood2)"/><rect x="270" y="279" width="6" height="22" fill="var(--rm-wood2)"/><rect x="340" y="279" width="6" height="22" fill="var(--rm-wood2)"/>
      <rect x="320" y="258" width="14" height="12" rx="3" fill="#fff"/><path d="M334 261 q7 0 0 7" fill="none" stroke="#fff" strokeWidth="2"/>
    </g>

    {/* 대화가 진행되면 나타나는 물건들 */}
    <g className={on(objects, 'fan')}>{/* 선풍기 */}
      <rect x="370" y="276" width="4" height="26" fill="#cfc7b8"/><ellipse cx="372" cy="304" rx="12" ry="4" fill="#cfc7b8"/>
      <circle cx="372" cy="262" r="15" fill="#f4efe4" stroke="#cfc7b8" strokeWidth="2"/>
      <g className="rm-fan-blades"><ellipse cx="372" cy="253" rx="4" ry="8" fill="#bcd7e6"/><ellipse cx="372" cy="271" rx="4" ry="8" fill="#bcd7e6"/><ellipse cx="363" cy="262" rx="8" ry="4" fill="#bcd7e6"/><ellipse cx="381" cy="262" rx="8" ry="4" fill="#bcd7e6"/></g>
    </g>
    <g className={on(objects, 'house')}>{/* 집 모형: 상 위 */}
      <path d="M284 270 v-16 h28 v16 z" fill="#f3e3c3"/><path d="M280 255 l18 -16 l18 16 z" fill="#d9894f"/><rect x="294" y="259" width="8" height="11" fill="var(--rm-wood2)"/><rect x="286" y="258" width="6" height="6" fill="var(--rm-sky1)"/>
    </g>
    <g className={on(objects, 'calendar')}>{/* 달력 */}
      <rect x="272" y="52" width="48" height="56" rx="4" fill="#fffaf0" stroke="var(--rm-wood2)" strokeWidth="2"/><rect x="272" y="52" width="48" height="14" rx="4" fill="#d9894f"/>
      <g fill="var(--rm-wood2)" opacity=".5">{[0, 1, 2, 3].flatMap(r => [0, 1, 2, 3].map(c => <rect key={`${r}${c}`} x={278 + c * 10} y={72 + r * 8} width="6" height="4" rx="1"/>))}</g>
      <circle cx="298" cy="88" r="5" fill="none" stroke="#d9894f" strokeWidth="2"/>
    </g>
    <g className={on(objects, 'building')}>{/* 건물 그림: 맨 윗칸이 최상층 */}
      <rect x="332" y="66" width="52" height="102" rx="3" fill="#e8dcc4" stroke="var(--rm-wood2)" strokeWidth="2"/>
      <g fill="var(--rm-sky1)">{[0, 1, 2, 3, 4].flatMap(r => [0, 1, 2].map(c => <rect key={`${r}${c}`} x={338 + c * 15} y={72 + r * 19} width="10" height="12" rx="1"/>))}</g>
      <g fill="#e3a24f" opacity=".85">{[0, 1, 2].map(c => <rect key={c} x={338 + c * 15} y="72" width="10" height="12" rx="1"/>)}</g>
    </g>
    <g className={on(objects, 'aircon')}>{/* 벽걸이 에어컨 */}
      <rect x="262" y="16" width="84" height="26" rx="8" fill="#f7f4ec" stroke="#d7cfbf" strokeWidth="2"/><rect x="270" y="33" width="68" height="4" rx="2" fill="#d7cfbf"/><circle cx="332" cy="25" r="2.5" fill="var(--rm-leaf)"/>
    </g>
    <g className={on(objects, 'piggy')}>{/* 저금통 */}
      <ellipse cx="132" cy="312" rx="24" ry="17" fill="#f2b6a4"/><circle cx="153" cy="308" r="8" fill="#f2b6a4"/><ellipse cx="158" cy="310" rx="4" ry="3" fill="#e59a86"/>
      <path d="M112 298 l-4 -8 l9 4 z M140 298 l2 -9 l7 7 z" fill="#e59a86"/><rect x="124" y="296" width="16" height="3" rx="1.5" fill="#b86a58"/><circle cx="147" cy="305" r="1.6" fill="#5a3a30"/>
      <rect x="114" y="326" width="6" height="6" rx="2" fill="#e59a86"/><rect x="142" y="326" width="6" height="6" rx="2" fill="#e59a86"/>
      <circle className="rm-coin" cx="128" cy="280" r="6" fill="var(--rm-sun)" stroke="#d9a533" strokeWidth="1.5"/>
    </g>
    <g className={on(objects, 'bell')}>{/* 알림 종 */}
      <line x1="104" y1="24" x2="104" y2="36" stroke="var(--rm-wood2)" strokeWidth="2"/><path d="M92 58 q0 -22 12 -22 q12 0 12 22 z" fill="var(--rm-sun)" stroke="#d9a533" strokeWidth="2"/><circle cx="104" cy="62" r="3.5" fill="#d9a533"/>
    </g>
    <g className={on(objects, 'garland')}>{/* 마무리: 깃발 장식과 꽃 */}
      <path d="M12 14 Q106 40 200 14 Q294 40 388 14" fill="none" stroke="var(--rm-wood2)" strokeWidth="1.5"/>
      {[40, 80, 120, 160, 240, 280, 320, 360].map((x, i) => <path key={x} d={`M${x} ${i % 2 ? 28 : 24} l7 -1 l-3 12 z`} fill={['#f2b6a4', '#e3a24f', '#a9c496', '#bfe4f3'][i % 4]}/>)}
      <circle cx="40" cy="238" r="5" fill="#f2b6a4"/><circle cx="56" cy="232" r="4" fill="#e3a24f"/>
    </g>
  </svg>;
}
