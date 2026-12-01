// 시온(Si°n) 로고: 푸른 계열의 둥근 글자 Si·n 과, 도(°) 자리에 놓인 노란 해. 온도와 햇빛을 한 번에 뜻한다.
// 화면 낭독에는 '시온'으로 읽힌다. 글자색은 화면 모드에 맞춰(라이트: 세이지 그린, 다크: 연한 하늘) 바뀌고, 해는 그대로 노랑이다(mono.css 의 --logo-blue).
export const LOGO = { green: 'var(--logo-blue, #98b283)', sun: '#f9c96b' } as const;
const STROKE = 74;

export function LogoMark({ size = 64 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="시온 Si°n" style={{ display: 'block' }}>
    <rect width="120" height="120" rx="26" fill="#f3f8fd"/>
    <path d="M 78 41 C 70 33 52 30 43 38 C 33 47 41 56 55 61 C 70 66 83 73 78 85 C 73 95 52 97 38 84" fill="none" stroke={LOGO.green} strokeWidth="15" strokeLinecap="round" strokeLinejoin="round"/>
    <circle cx="95" cy="29" r="9" fill={LOGO.sun}/>
    <g stroke={LOGO.sun} strokeWidth="4.2" strokeLinecap="round"><path d="M 95 11.5 V 15.5"/><path d="M 82 15.5 L 84.8 18.3"/><path d="M 108 15.5 L 105.2 18.3"/></g>
  </svg>;
}

export function Logo({ size = 'md', className = '' }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return <span className={`wordmark wordmark--${size} ${className}`.trim()}>
    <svg viewBox="355 295 830 385" role="img" aria-label="시온 Si°n" focusable="false">
      <g fill="none" stroke={LOGO.green} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round">
        <path d="M 612 428 C 578 398 470 378 428 425 C 392 468 462 492 520 503 C 590 516 632 545 612 588 C 585 640 480 640 410 590"/>
        <path d="M 953 505 V 622"/>
        <path d="M 953 622 V 510 C 953 468 995 458 1040 458 C 1092 458 1124 490 1124 545 V 622"/>
      </g>
      <rect x="685" y="489" width="86" height="171" rx="43" fill={LOGO.green}/>
      <circle cx="719" cy="437" r="43" fill={LOGO.green}/>
      <circle cx="858" cy="418" r="50" fill={LOGO.sun}/>
      <g stroke={LOGO.sun} strokeWidth="20" strokeLinecap="round"><path d="M 860 324 V 342"/><path d="M 791 352 L 803 365"/><path d="M 926 352 L 914 365"/></g>
    </svg>
  </span>;
}
