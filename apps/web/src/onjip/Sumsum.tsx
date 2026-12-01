// 홈 카드의 숨숨이. 상황에 맞는 모션을 보여 준다. 장식이라 화면 낭독에서는 숨기고(멘트는 카드의 추천 행동 문장이 같은 내용을 글로 준다), 눌러지는 것을 막지 않는다.
// 새 디자인(글래스)에서만 나온다. 모션은 앱이 열린 뒤 미리 받아 두고(sumsumKind.preloadMotions), 받는 동안에는 자리만 비워 두었다가 준비되면 부드럽게 나타난다.
// 정지 그림은 모션 파일을 끝내 못 받았을 때만 보여 준다.
import { useEffect, useMemo, useState } from 'react';
import startCharacter from '../assets/start-character.png?inline';
import { readLocal } from './store';
import { MOTIONS, bubbleLines, loadMotion, preloadMotions, withMode, type SumsumKind } from './sumsumKind';
import { useTheme } from './theme';
import { SITUATION_OF_KIND } from './closet/items';
import decoUrl from 'virtual:sumsum-deco';
import { decorate } from './closet/props';
import { propsFor } from './closet/store';
import { useCloset } from './closet/useCloset';

if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test') window.setTimeout(preloadMotions, 200);

/** 모션 문서(iframe 안)에 소품 그리기를 끼워 넣는다. 모션이 그린 직후의 그림에서 지붕·굴뚝 자리를 찾아 소품을 얹으므로, 모션 파일과 숨숨이 그림은 그대로이고 모션이 움직이는 대로 소품도 따라간다. 소품이 없으면 문서를 그대로 둔다. */
function withProps(html: string, set: Record<string, string>, sit: string): string {
  if (!Object.keys(set).length) return html;
  const i = html.lastIndexOf('</body>');
  const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  if (decoUrl) { // 운영: 배포 서버가 인라인 스크립트를 막아서, 따로 내보낸 파일을 부르고 설정은 속성으로 넘긴다
    const ext = `<script src="${decoUrl}" data-set="${attr(JSON.stringify(set))}" data-sit="${sit}"></script>`;
    return i < 0 ? html + ext : html.slice(0, i) + ext + html.slice(i);
  }
  const code = `(function(){var decorate=${decorate.toString()};var SET=${JSON.stringify(set)},SIT=${JSON.stringify(sit)};function go(){var s=window.sumsum;if(!s||!s.clip){setTimeout(go,60);return}var cv=document.getElementById('c'),d0=s.clip.draw,t0=performance.now(),st={},calm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;s.clip.draw=function(ctx,t){d0(ctx,t);try{var n=(performance.now()-t0)/1000;decorate(ctx,cv.width,cv.height,SET,SIT,calm?1.1:n,calm?9:n,st)}catch(e){}}}go()})()`;
  const tag = '<script>' + code.split('</script').join('<\/script') + '</' + 'script>';
  return i < 0 ? html + tag : html.slice(0, i) + tag + html.slice(i);
}

export function Sumsum({ kind }: { kind: SumsumKind | null }) {
  const theme = useTheme();
  const useMode = readLocal().useMode === 'saving' ? 'saving' : 'comfort';
  const [doc, setDoc] = useState<{ kind: SumsumKind; html: string } | null>(null);
  const [failed, setFailed] = useState<SumsumKind | null>(null);
  const closet = useCloset();
  const [shown, setShown] = useState<SumsumKind | null>(null); // 모션 창이 다 그려져 보여 줄 준비가 된 상황
  useEffect(() => {
    if (!kind || theme !== 'mono') return;
    let alive = true;
    setFailed(null);
    loadMotion(kind).then(html => { if (alive) setDoc({ kind, html: withMode(html, useMode) }); }, () => { if (alive) setFailed(kind); });
    return () => { alive = false; };
  }, [kind, theme]);
  const sit = kind ? SITUATION_OF_KIND[kind] : 'normal';
  const setKey = JSON.stringify(propsFor(closet, sit));
  const raw = kind && doc?.kind === kind ? doc.html : null;
  const motion = useMemo(() => raw ? withProps(raw, JSON.parse(setKey) as Record<string, string>, sit) : null, [raw, setKey, sit]);
  if (theme !== 'mono') return null;
  const lines = kind ? bubbleLines(kind, useMode) : null;
  const ready = !!kind && shown === kind;
  return <div className="wm-sumsum wm-sumsum--side" data-bubble={lines ? 'on' : undefined} aria-hidden="true" data-testid="sumsum" data-kind={motion ? kind : failed === kind ? 'still' : 'loading'}>
    {lines && ready && <p key="loop" className={`wm-sumsum__bubble wm-sumsum__bubble--${kind} wm-sumsum__bubble--loop`}>{lines.map(l => <span key={l}>{l}</span>)}</p>}
    {motion && kind && <span className="wm-sumsum__stage"><iframe key={kind} title={MOTIONS[kind].label} srcDoc={motion} scrolling="no" tabIndex={-1} className={`wm-sumsum__frame${ready ? ' is-ready' : ''}`} style={{ aspectRatio: String(MOTIONS[kind].ratio) }} onLoad={() => setShown(kind)}/></span>}
    {!motion && failed === kind && <img src={startCharacter} alt="" width={96} height={76}/>}
  </div>;
}
