// 체감(더워요·괜찮아요·추워요)을 묻는 버튼의 표정 아이콘. 5단계 표정 중 1·3·5번 모습을 쓴다.
//  괜찮아요 = 1번(짙은 초록 웃는 얼굴), 추워요 = 3번(담백한 표정, 차분한 블루), 더워요 = 5번(빨간 힘든 얼굴).
//  색은 표정 자체에 들어 있고, 글자 라벨이 항상 함께 있어서 색만으로 구분하지 않는다.
import type { ComfortFeeling } from '../contracts';

const FACE: Record<ComfortFeeling, { fill: string }> = { ok: { fill: '#8fa068' }, cold: { fill: '#8fb4d6' }, hot: { fill: '#e35a52' } };
const INK = '#2f3652';

export function FeelFace({ f, size = 36 }: { f: ComfortFeeling; size?: number }) {
  return <svg className="feel-face" data-f={f} width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <circle cx="24" cy="24" r="22" fill={FACE[f].fill}/>
    {f === 'ok' && <>
      <path d="M12.5 19.5q2.5-2.6 5 0M30.5 19.5q2.5-2.6 5 0" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round"/>
      <path d="M14 27h20q-1 8.5-10 8.5T14 27z" fill={INK}/>
    </>}
    {f === 'cold' && <>
      <circle cx="17" cy="20" r="2.3" fill={INK}/><circle cx="31" cy="20" r="2.3" fill={INK}/>
      <path d="M17 32h14" stroke={INK} strokeWidth="2.6" strokeLinecap="round"/>
    </>}
    {f === 'hot' && <>
      <path d="M12.5 21q2.5 2.2 5 0M30.5 21q2.5 2.2 5 0" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round"/>
      <path d="M16 35q8-8.5 16 0q-1.4-3.2-2.6-3.2q-5.4-1.6-10.8 0q-1.2 0-2.6 3.2z" fill={INK}/>
    </>}
  </svg>;
}
