// 홈 카드의 숨숨이. 상황에 맞는 모션을 보여 준다. 장식이라 화면 낭독에서는 숨기고(멘트는 카드의 추천 행동 문장이 같은 내용을 글로 준다), 눌러지는 것을 막지 않는다.
// 새 디자인(글래스)에서만 나온다. 모션은 앱이 열린 뒤 미리 받아 두고(sumsumKind.preloadMotions), 받는 동안에는 자리만 비워 두었다가 준비되면 부드럽게 나타난다.
// 정지 그림은 모션 파일을 끝내 못 받았을 때만 보여 준다.
import { useEffect, useState } from 'react';
import startCharacter from '../assets/start-character.png?inline';
import { readLocal } from './store';
import { MOTIONS, bubbleLines, loadMotion, preloadMotions, withMode, type SumsumKind } from './sumsumKind';
import { useTheme } from './theme';

if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test') window.setTimeout(preloadMotions, 200);

export function Sumsum({ kind }: { kind: SumsumKind | null }) {
  const theme = useTheme();
  const useMode = readLocal().useMode === 'saving' ? 'saving' : 'comfort';
  const [doc, setDoc] = useState<{ kind: SumsumKind; html: string } | null>(null);
  const [failed, setFailed] = useState<SumsumKind | null>(null);
  const [shown, setShown] = useState<SumsumKind | null>(null); // 모션 창이 다 그려져 보여 줄 준비가 된 상황
  useEffect(() => {
    if (!kind || theme !== 'mono') return;
    let alive = true;
    setFailed(null);
    loadMotion(kind).then(html => { if (alive) setDoc({ kind, html: withMode(html, useMode) }); }, () => { if (alive) setFailed(kind); });
    return () => { alive = false; };
  }, [kind, theme]);
  if (theme !== 'mono') return null;
  const motion = kind && doc?.kind === kind ? doc.html : null;
  const lines = kind ? bubbleLines(kind, useMode) : null;
  const ready = !!kind && shown === kind;
  return <div className="wm-sumsum wm-sumsum--side" data-bubble={lines ? 'on' : undefined} aria-hidden="true" data-testid="sumsum" data-kind={motion ? kind : failed === kind ? 'still' : 'loading'}>
    {lines && ready && <p key="loop" className={`wm-sumsum__bubble wm-sumsum__bubble--${kind} wm-sumsum__bubble--loop`}>{lines.map(l => <span key={l}>{l}</span>)}</p>}
    {motion && kind && <iframe key={kind} title={MOTIONS[kind].label} srcDoc={motion} scrolling="no" tabIndex={-1} className={`wm-sumsum__frame${ready ? ' is-ready' : ''}`} style={{ aspectRatio: String(MOTIONS[kind].ratio) }} onLoad={() => setShown(kind)}/>}
    {!motion && failed === kind && <img src={startCharacter} alt="" width={96} height={76}/>}
  </div>;
}
