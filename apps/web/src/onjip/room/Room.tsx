import { useMode } from '../theme';
// 숨숨이의 방. 살짝 위에서 내려다보는 시점의 아늑한 방 한 칸(뒤쪽 벽 + 양옆 벽 + 원목 바닥)을 SVG로 직접 그렸다. 외부 이미지 없음.
// 처음부터 기본 가구(러그·안락의자·작은 탁자·선반·창문)가 있고, 온보딩 구간이 끝날 때마다(stage 0→4) 장식이 한 번에 한 묶음씩 부드럽게 더해진다.
//   stage 1 주거 정보 완료  : 화분 · 작은 액자
//   stage 2 생활 습관 완료  : 쿠션 · 책
//   stage 3 목표 설정 완료  : 저금통 · 노트
//   stage 4 온보딩 완료     : 스탠드 조명 · 전구 줄 · 따뜻한 빛
// 숨숨이는 방과 같은 비율의 상자 위에 겹쳐 놓아(Actor), 화면 크기가 달라져도 방과 숨숨이의 크기 비율이 늘 같다. 가구와 소품은 숨숨이가 서는 가운데를 비우고 양옆과 벽 위쪽에 둔다. 창밖 하늘·햇빛은 부모(.rm)의 data-sun 값으로 바뀐다(room.css).
// 라이트는 크림·세이지 방, 다크는 네이비 톤으로 바꾼 같은 방. 색 값 하나하나를 화면 모드에 맞춰 고른다.
const BLUE: Record<string, string> = {"#f8edd8":"#dde6f3","#eedebf":"#c3d4ea","#ead9b8":"#bccee6","#d9c49c":"#a1b7d4","#e6bb82":"#8eafda","#c99556":"#5f89c0","#d2e2c0":"#c3cfdf","#a9c596":"#9aabc1","#d2a56c":"#7499ca","#b58450":"#587dad","#f8dcb4":"#c2d3eb","#e8bd88":"#94b3dc","#7a5a30":"#365174","#e3d0ab":"#afc4df","#b98a52":"#5a80b1","#e4cfa6":"#abc1df","#ead7b0":"#b4cae6","#fbf0d6":"#dde7f4","#c9a373":"#7999c3","#d1ac79":"#80a0ca","#f4e8cf":"#d3e0f0","#b9d3ab":"#aebdd0","#9db98f":"#92a2b6","#e2bd8b":"#92b2db","#a87a45":"#4c71a1","#f2c9a6":"#b3c9e6","#c3d6b2":"#b5c2d3","#eab983":"#92b2db","#f6d4a6":"#b6cbe7","#dcb17c":"#83a7d5","#b88a5c":"#6385b1","#d98f68":"#719ad0","#e9a67e":"#8eaed9","#c99a62":"#6a90c1","#f6e3c3":"#cbdaee","#f0b99b":"#a9c2e2","#f2b6a4":"#b1c8e5","#e59a86":"#91b1da","#b86a58":"#5f83b1","#5a3a30":"#334357","#c9b89a":"#9eafc5","#f3d79d":"#adc4e3","#5a3f1c":"#213755"};
const on = (stage: number, n: number, kind = 'rm-obj') => (stage >= n ? `${kind} is-on` : kind);

export function Room({ stage }: { stage: number }) {
  const dark = useMode() === 'dark';
  const c = (h: string) => (dark ? BLUE[h.toLowerCase()] ?? h : h);
  return <svg className="rm-room" viewBox="0 0 400 340" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="rm-wall-b" x1="0" y1="-120" x2="0" y2="190" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={c("#f8edd8")}/><stop offset="1" stopColor={c("#eedebf")}/></linearGradient>
      <linearGradient id="rm-wall-l" x1="0" y1="0" x2="50" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={c("#ead9b8")}/><stop offset="1" stopColor={c("#d9c49c")}/></linearGradient>
      <linearGradient id="rm-wall-r" x1="400" y1="0" x2="350" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={c("#ead9b8")}/><stop offset="1" stopColor={c("#d9c49c")}/></linearGradient>
      <radialGradient id="rm-floor" cx="200" cy="262" r="300" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={c("#e6bb82")}/><stop offset="1" stopColor={c("#c99556")}/></radialGradient>
      <radialGradient id="rm-rug" cx=".5" cy=".4" r=".7"><stop offset="0" stopColor={c("#d2e2c0")}/><stop offset="1" stopColor={c("#a9c596")}/></radialGradient>
      <linearGradient id="rm-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c("#d2a56c")}/><stop offset="1" stopColor={c("#b58450")}/></linearGradient>
      <linearGradient id="rm-chair" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c("#f8dcb4")}/><stop offset="1" stopColor={c("#e8bd88")}/></linearGradient>
      <linearGradient id="rm-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--rm-sky1)"/><stop offset="1" stopColor="var(--rm-sky2)"/></linearGradient>
      <radialGradient id="rm-sunglow"><stop offset="0" stopColor="var(--rm-sun)" stopOpacity=".95"/><stop offset="1" stopColor="var(--rm-sun)" stopOpacity="0"/></radialGradient>
      <linearGradient id="rm-beamg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--rm-beam)" stopOpacity=".5"/><stop offset="1" stopColor="var(--rm-beam)" stopOpacity="0"/></linearGradient>
      <radialGradient id="rm-lampglow"><stop offset="0" stopColor={c("#ffd98a")} stopOpacity=".6"/><stop offset="1" stopColor={c("#ffd98a")} stopOpacity="0"/></radialGradient>
      <radialGradient id="rm-warm" cx="200" cy="150" r="260" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={c("#ffe2a0")} stopOpacity="0"/><stop offset="1" stopColor={c("#f6b86a")} stopOpacity=".22"/></radialGradient>
      <linearGradient id="rm-baseshade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c("#7a5a30")} stopOpacity=".22"/><stop offset="1" stopColor={c("#7a5a30")} stopOpacity="0"/></linearGradient>
      <filter id="rm-soft" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="3.2"/></filter>
      <clipPath id="rm-floorclip"><polygon points="-600,236 0,236 50,190 350,190 400,236 1000,236 1000,700 -600,700"/></clipPath>
    </defs>

    {/* 벽과 바닥(한 점 원근): 바깥은 같은 색으로 이어 붙여 화면이 넓어도 방이 끊기지 않는다 */}
    <rect x="-600" y="-600" width="1600" height="1300" fill={c("#e3d0ab")}/>
    <polygon points="-600,236 0,236 50,190 350,190 400,236 1000,236 1000,700 -600,700" fill="url(#rm-floor)"/>
    <g clipPath="url(#rm-floorclip)" stroke={c("#b98a52")} strokeOpacity=".38" fill="none">
      {[50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350].map(x => <line key={x} x1={x} y1="190" x2={200 + (x - 200) * 5.5} y2="460" strokeWidth="1.1"/>)}
      {[198, 208, 221, 238, 260, 290, 330, 385].map(y => <line key={y} x1="-600" x2="1000" y1={y} y2={y} strokeWidth=".9" strokeOpacity=".28"/>)}
    </g>
    <polygon points="-600,-600 50,-600 50,190 0,236 -600,236" fill="url(#rm-wall-l)"/>
    <polygon points="1000,-600 350,-600 350,190 400,236 1000,236" fill="url(#rm-wall-r)"/>
    <rect x="50" y="-600" width="300" height="790" fill="url(#rm-wall-b)"/>
    {/* 아래쪽 벽판과 띠(허리 높이): 벽이 밋밋하지 않게 */}
    <polygon points="0,196 50,150 50,179 0,224" fill={c("#e4cfa6")} opacity=".75"/><polygon points="400,196 350,150 350,179 400,224" fill={c("#e4cfa6")} opacity=".75"/>
    <rect x="50" y="150" width="300" height="29" fill={c("#ead7b0")} opacity=".8"/>
    <rect x="50" y="149" width="300" height="3" fill={c("#fbf0d6")}/><polygon points="0,194 50,148 50,151 0,197" fill={c("#fbf0d6")} opacity=".8"/><polygon points="400,194 350,148 350,151 400,197" fill={c("#fbf0d6")} opacity=".8"/>
    <polygon points="0,224 50,179 50,190 0,236" fill={c("#c9a373")}/>{/* 걸레받이 */}
    <polygon points="400,224 350,179 350,190 400,236" fill={c("#c9a373")}/>
    <rect x="50" y="179" width="300" height="11" fill={c("#d1ac79")}/>
    <rect x="50" y="179" width="300" height="2" fill={c("#fff3d6")} opacity=".6"/>
    <rect x="50" y="190" width="300" height="16" fill="url(#rm-baseshade)"/>{/* 벽 아래 바닥의 옅은 그늘 */}
    <rect x="50" y="-600" width="10" height="790" fill={c("#000")} opacity=".05"/>{/* 모서리 그늘 */}
    <rect x="340" y="-600" width="10" height="790" fill={c("#000")} opacity=".05"/>

    {/* 창문: 하늘과 해. 창문 방향 답에 따라 해의 위치·하늘색이 바뀐다 */}
    <g transform="translate(0,-14)">
      <rect x="112" y="58" width="82" height="68" rx="7" fill={c("#fffaf0")}/>
      <rect x="119" y="65" width="68" height="54" rx="4" fill="url(#rm-sky)"/>
      <circle className="rm-sun-glow" cx="153" cy="88" r="26" fill="url(#rm-sunglow)"/>
      <circle className="rm-sun" cx="153" cy="88" r="8" fill="var(--rm-sun)"/>
      <ellipse cx="134" cy="106" rx="12" ry="5" fill={c("#fff")} opacity=".85"/><ellipse cx="144" cy="103" rx="9" ry="5" fill={c("#fff")} opacity=".85"/>
      <rect x="151" y="65" width="3" height="54" fill={c("#fffaf0")}/><rect x="119" y="90" width="68" height="3" fill={c("#fffaf0")}/>
      <rect x="106" y="124" width="94" height="9" rx="4.5" fill={c("#f4e8cf")}/>
      <path d="M104 54 H124 L120 130 H104 Z" fill={c("#b9d3ab")}/><path d="M202 54 H182 L186 130 H202 Z" fill={c("#b9d3ab")}/>
      <path d="M110 56 L112 128 M118 56 L119 128" stroke={c("#9db98f")} strokeWidth="1" fill="none" opacity=".7"/><path d="M196 56 L194 128 M188 56 L187 128" stroke={c("#9db98f")} strokeWidth="1" fill="none" opacity=".7"/>
      <rect x="100" y="52" width="106" height="4" rx="2" fill={c("#b58450")}/>
    </g>
    <polygon className="rm-beam" points="120,114 186,114 252,262 98,262" fill="url(#rm-beamg)"/>

    {/* 러그: 숨숨이가 서는 자리 */}
    <ellipse cx="200" cy="292" rx="128" ry="34" fill={c("#7a5a30")} opacity=".18" filter="url(#rm-soft)"/>
    <ellipse cx="200" cy="288" rx="124" ry="31" fill="url(#rm-rug)"/>
    <ellipse cx="200" cy="288" rx="104" ry="24" fill="none" stroke={c("#fffaf0")} strokeOpacity=".7" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round"/>

    {/* 뒤 오른쪽 모서리 선반 */}
    <g>
      <ellipse cx="322" cy="190" rx="22" ry="5" fill={c("#7a5a30")} opacity=".22" filter="url(#rm-soft)"/>
      <rect x="302" y="112" width="40" height="78" rx="5" fill="url(#rm-wood)"/>
      <rect x="302" y="112" width="40" height="5" rx="2.5" fill={c("#e2bd8b")}/>
      <rect x="307" y="121" width="30" height="31" rx="3" fill={c("#a87a45")}/><rect x="307" y="156" width="30" height="31" rx="3" fill={c("#a87a45")}/>
      <rect x="307" y="121" width="30" height="3" fill={c("#000")} opacity=".1"/><rect x="307" y="156" width="30" height="3" fill={c("#000")} opacity=".1"/>
      <rect x="311" y="136" width="9" height="16" rx="2" fill={c("#f2c9a6")}/><rect x="321" y="140" width="8" height="12" rx="2" fill={c("#c3d6b2")}/>
    </g>

    {/* 왼쪽 안락의자 */}
    <g>
      <ellipse cx="52" cy="266" rx="46" ry="9" fill={c("#7a5a30")} opacity=".25" filter="url(#rm-soft)"/>
      <rect x="22" y="192" width="62" height="52" rx="22" fill="url(#rm-chair)"/>
      <rect x="22" y="192" width="62" height="14" rx="7" fill={c("#fff")} opacity=".22"/>
      <rect x="10" y="222" width="22" height="38" rx="11" fill={c("#eab983")}/><rect x="74" y="222" width="22" height="38" rx="11" fill={c("#eab983")}/>
      <rect x="22" y="232" width="62" height="26" rx="12" fill={c("#f6d4a6")}/><rect x="22" y="232" width="62" height="7" rx="3.5" fill={c("#fff")} opacity=".3"/>
      <rect x="20" y="256" width="6" height="9" rx="3" fill={c("#a87a45")}/><rect x="80" y="256" width="6" height="9" rx="3" fill={c("#a87a45")}/>
    </g>

    {/* 오른쪽 작은 둥근 탁자 */}
    <g>
      <ellipse cx="346" cy="272" rx="30" ry="7" fill={c("#7a5a30")} opacity=".25" filter="url(#rm-soft)"/>
      <rect x="342" y="252" width="7" height="20" fill={c("#a87a45")}/>
      <ellipse cx="346" cy="271" rx="16" ry="4" fill={c("#a87a45")}/>
      <ellipse cx="346" cy="250" rx="26" ry="8" fill={c("#b58450")}/><ellipse cx="346" cy="248" rx="26" ry="8" fill={c("#dcb17c")}/>
      <rect x="340" y="233" width="12" height="14" rx="4" fill={c("#fffaf0")}/><path d="M352 237 q6 0 0 6" fill="none" stroke={c("#fffaf0")} strokeWidth="2.2"/><ellipse cx="346" cy="233" rx="6" ry="1.6" fill={c("#b88a5c")}/>
    </g>

    {/* ── 온보딩 구간이 끝날 때마다 더해지는 장식 ── */}
    <g className={on(stage, 1)}>{/* 주거 정보 완료: 화분 · 작은 액자 */}
      <ellipse cx="374" cy="236" rx="19" ry="5" fill={c("#7a5a30")} opacity=".22" filter="url(#rm-soft)"/>
      <path d="M362 222 h24 l-3 22 h-18 z" fill={c("#d98f68")}/><rect x="361" y="219" width="26" height="6" rx="3" fill={c("#e9a67e")}/>
      <path d="M374 220 C366 200 362 192 360 182 C370 186 374 200 374 220 Z M374 220 C380 198 388 190 394 186 C392 202 384 212 374 220 Z M374 221 C372 200 374 188 378 176 C382 192 380 208 374 221 Z" fill={c("#86b072")}/>
      <rect x="296" y="60" width="44" height="36" rx="4" fill={c("#c99a62")}/><rect x="300" y="64" width="36" height="28" rx="2" fill={c("#fff7e4")}/>
      <rect x="302" y="66" width="32" height="24" fill={c("#cfe6f1")}/><path d="M302 90 Q312 80 322 86 T334 82 V90 Z" fill={c("#a9c596")}/>
      <path d="M314 80 v-8 l7 -5 l7 5 v8 z" fill={c("#f6e3c3")}/><path d="M312 73 l9 -7 l9 7 z" fill={c("#d98f68")}/><rect x="319" y="75" width="4" height="5" fill={c("#b58450")}/>
    </g>
    <g className={on(stage, 2)}>{/* 생활 습관 완료: 쿠션 · 책 */}
      <ellipse cx="44" cy="228" rx="15" ry="13" fill={c("#b9d3ab")}/><ellipse cx="44" cy="224" rx="12" ry="7" fill={c("#fff")} opacity=".25"/>
      <ellipse cx="66" cy="231" rx="13" ry="12" fill={c("#f0b99b")}/><ellipse cx="66" cy="227" rx="10" ry="6" fill={c("#fff")} opacity=".25"/>
      <rect x="333" y="239" width="26" height="6" rx="2" fill={c("#8fb2c9")}/><rect x="335" y="233" width="22" height="6" rx="2" fill={c("#f2c9a6")}/><rect x="334" y="227" width="21" height="6" rx="2" fill={c("#a9c596")}/>
      <rect x="338" y="229" width="1.6" height="3" fill={c("#fff")} opacity=".7"/>
    </g>
    <g className={on(stage, 3)}>{/* 목표 설정 완료: 저금통 · 노트 */}
      <ellipse cx="322" cy="112" rx="14" ry="3" fill={c("#7a5a30")} opacity=".18"/>
      <ellipse cx="322" cy="104" rx="11" ry="8.5" fill={c("#f2b6a4")}/><circle cx="332" cy="102" r="4.2" fill={c("#f2b6a4")}/><ellipse cx="334.5" cy="103" rx="2" ry="1.5" fill={c("#e59a86")}/>
      <path d="M314 97 l-2 -5 l5 2 z M324 96 l1 -5 l4 4 z" fill={c("#e59a86")}/><rect x="318" y="96" width="8" height="1.8" rx=".9" fill={c("#b86a58")}/><circle cx="329.5" cy="101" r=".9" fill={c("#5a3a30")}/>
      <rect x="309" y="108" width="3.5" height="4" rx="1.4" fill={c("#e59a86")}/><rect x="326" y="108" width="3.5" height="4" rx="1.4" fill={c("#e59a86")}/>

      <rect x="311" y="146" width="18" height="6" rx="1.5" fill={c("#fff7e4")}/><rect x="311" y="146" width="3" height="6" fill={c("#a9c596")}/><path d="M318 149 h9" stroke={c("#c9b89a")} strokeWidth=".8"/>
    </g>
    <g className={on(stage, 4, 'rm-fade')}>{/* 온보딩 완료: 스탠드 조명 · 전구 줄 · 따뜻한 빛 */}
      <circle cx="86" cy="104" r="64" fill="url(#rm-lampglow)"/>
      <ellipse cx="86" cy="190" rx="12" ry="3.5" fill={c("#7a5a30")} opacity=".28"/>
      <ellipse cx="86" cy="189" rx="9" ry="3" fill={c("#a87a45")}/><rect x="84.5" y="104" width="3" height="85" rx="1.5" fill={c("#b58450")}/>
      <path d="M72 106 L77 84 H95 L100 106 Z" fill={c("#fbe7bd")}/><path d="M72 106 L77 84 H95 L100 106 Z" fill={c("#fff")} opacity=".28"/><ellipse cx="86" cy="106" rx="14" ry="3" fill={c("#f3d79d")}/>
      <path d="M58 22 Q104 44 150 28 T250 32 T342 24" fill="none" stroke={c("#b58450")} strokeWidth="1.1"/>
      {[[80, 33], [104, 39], [128, 38], [152, 29], [178, 30], [204, 33], [230, 33], [256, 32], [282, 30], [308, 28], [332, 26]].map(([x, y]) => <g key={x}><circle cx={x} cy={y + 2} r="6" fill={c("#ffd98a")} opacity=".35"/><circle cx={x} cy={y + 2} r="2.6" fill={c("#ffe9b0")}/></g>)}
      <rect x="-600" y="-600" width="1600" height="1300" fill="url(#rm-warm)"/>
    </g>
    {/* 숨숨이가 서는 자리의 그림자(숨숨이는 Actor 가 이 위에 겹쳐 놓는다) */}
    <ellipse cx="200" cy="338" rx="74" ry="7" fill={c("#5a3f1c")} opacity=".28" filter="url(#rm-soft)"/>
  </svg>;
}
