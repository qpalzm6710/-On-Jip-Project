// 홈 카드의 숨숨이. 상황에 맞는 모션이 있으면 움직이는 숨숨이를, 아직 없으면 정지 그림을 보여 준다. 장식이라 화면 낭독에서는 숨기고(멘트는 카드의 추천 행동 문장이 같은 내용을 글로 준다), 눌러지는 것을 막지 않는다.
// 새 디자인(글래스)에서만 나온다. 모션은 필요할 때 내려받고(상황마다 40~100KB), 움직임 줄이기 설정이면 모션 파일이 스스로 멈춘다.
import { useEffect, useState } from 'react';
import startCharacter from '../assets/start-character.png?inline';
import { readLocal } from './store';
import { MOTIONS, bubbleLines, withMode, type SumsumKind } from './sumsumKind';
import { useTheme } from './theme';

export function Sumsum({ kind }: { kind: SumsumKind | null }) {
  const theme = useTheme();
  const useMode = readLocal().useMode === 'saving' ? 'saving' : 'comfort';
  const [doc, setDoc] = useState<{ kind: SumsumKind; html: string } | null>(null);
  useEffect(() => {
    if (!kind || theme !== 'mono') return;
    let alive = true;
    void MOTIONS[kind].load().then(html => { if (alive) setDoc({ kind, html: withMode(html, useMode) }); }).catch(() => undefined); // 못 받으면 정지 그림이 남는다
    return () => { alive = false; };
  }, [kind, theme]);
  if (theme !== 'mono') return null;
  const motion = kind && doc?.kind === kind ? doc.html : null;
  const lines = kind ? bubbleLines(kind, useMode) : null;
  return <div className="wm-sumsum wm-sumsum--side" data-bubble={lines ? 'on' : undefined} aria-hidden="true" data-testid="sumsum" data-kind={motion ? kind : 'still'}>
    {lines && <p key={motion ? 'loop' : 'still'} className={`wm-sumsum__bubble wm-sumsum__bubble--${kind}${motion ? ' wm-sumsum__bubble--loop' : ''}`}>{lines.map(l => <span key={l}>{l}</span>)}</p>}
    {motion && kind
      ? <iframe title={MOTIONS[kind].label} srcDoc={motion} scrolling="no" tabIndex={-1} style={{ aspectRatio: String(MOTIONS[kind].ratio) }}/>
      : <img src={startCharacter} alt="" width={96} height={76}/>}
  </div>;
}
