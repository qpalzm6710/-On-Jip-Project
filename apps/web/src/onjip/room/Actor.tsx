// 방 안의 숨숨이. 첫 화면에서만 손을 흔드는 인사 숨숨이(wave), 그다음부터 끝까지는 말하는 숨숨이(talk).
// 두 모션 모두 방과 같은 비율의 상자(.rm-box) 안에서 크기·자리를 고정해 겹쳐 놓는다. 단계가 바뀌어도 크기·자리·표정은 달라지지 않는다(표정 연출 없음).
// 모션 파일을 받는 동안은 비워 두었다가 준비되면 부드럽게 나타나고, 끝내 못 받으면 입을 다문 정지 그림(talk-still)을 보여 준다.
import { useEffect, useState } from 'react';
import stillImg from '../../assets/sumsum/talk-still.webp?inline';
import { MOTIONS, loadMotion, withMode, type SumsumKind } from '../sumsumKind';

const testMode = import.meta.env.MODE === 'test';
// 첫 인사가 갑자기 바뀌지 않도록 시작 흐름이 열리면 두 모션을 미리 받아 둔다.
if (!testMode && typeof window !== 'undefined' && window.location.pathname.startsWith('/start')) window.setTimeout(() => { for (const k of ['wave', 'talk'] as const) void loadMotion(k).catch(() => undefined); }, 100);

// 두 모션 그림의 캔버스 여백이 달라서, 숨숨이 몸 크기가 같아지도록 상자 너비를 맞춘다(방 그림 400칸 기준).
const BOX: Record<'wave' | 'talk', { width: number }> = { talk: { width: 216 }, wave: { width: 244 } };

export function Actor({ greeting }: { greeting: boolean }) {
  const kind: 'wave' | 'talk' = greeting ? 'wave' : 'talk';
  const [doc, setDoc] = useState<{ kind: SumsumKind; html: string } | null>(null);
  const [ready, setReady] = useState<SumsumKind | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (testMode) { setFailed(true); return; }
    let alive = true; setFailed(false);
    loadMotion(kind).then(html => { if (alive) setDoc({ kind, html: withMode(html, 'comfort') }); }, () => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [kind]);
  const motion = doc?.kind === kind ? doc : null;
  const w = BOX[kind].width / 400 * 100;
  return <div className="rm-actor" aria-hidden="true" style={{ width: `${w}%`, aspectRatio: String(MOTIONS[kind].ratio) }} data-kind={kind}>
    {failed && <img className="rm-actor__still" src={stillImg} alt=""/>}
    <span className="rm-badge">숨숨이</span>
    {motion && <iframe key={motion.kind} title={MOTIONS[motion.kind].label} srcDoc={motion.html} scrolling="no" tabIndex={-1} className="rm-actor__motion" style={{ opacity: motion && ready === kind ? 1 : 0 }} onLoad={() => setReady(motion.kind)}/>}
  </div>;
}
