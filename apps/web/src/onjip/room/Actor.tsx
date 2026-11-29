// 방 안의 숨숨이. 기본 모습은 기존 캐릭터 그림이고, 더위·고민·환기 장면에서는 홈에서 쓰는 모션 파일(sumsumKind)로 바뀐다.
// 모션을 못 받으면 그림 그대로 있고, 표정은 CSS(흔들림·땀방울·물음표 등)로만 가볍게 표현한다. 장식이라 화면 낭독에서는 숨긴다.
import { useEffect, useState } from 'react';
import startCharacter from '../../assets/start-character.png?inline';
import { MOTIONS, loadMotion, withMode, type SumsumKind } from '../sumsumKind';
import type { Mood } from './scenario';

// 첫 화면에서만 손을 흔드는 인사 숨숨이(wave). 그다음부터는 전부 말하는 숨숨이(talk). 표정 변화는 땀방울·물음표·반짝임과 몸짓(CSS)으로 가볍게 보탠다.
const testMode = import.meta.env.MODE === 'test';

// 첫 인사가 정지 그림에서 모션으로 갑자기 바뀌지 않도록, 시작 흐름이 열리면 인사·말하기 모션을 미리 받아 둔다.
if (!testMode && typeof window !== 'undefined' && window.location.pathname.startsWith('/start')) window.setTimeout(() => { for (const k of ['wave', 'talk'] as const) void loadMotion(k).catch(() => undefined); }, 100);

/** 기존 캐릭터 그림은 바탕이 불투명한 연한 색이라, 가장자리에서 이어진 바탕색만 투명하게 만들어 방 위에 얹는다(그림 파일은 바꾸지 않는다). 못 만들면 원본을 쓴다. */
let cutoutPromise: Promise<string> | null = null;
function cutout(src: string): Promise<string> {
  cutoutPromise ??= new Promise<string>(resolve => {
    const img = new Image();
    img.onerror = () => resolve(src);
    img.onload = () => {
      try {
        const W = img.width, H = img.height, c = document.createElement('canvas'); c.width = W; c.height = H;
        const ctx = c.getContext('2d'); if (!ctx) { resolve(src); return; }
        ctx.drawImage(img, 0, 0); const data = ctx.getImageData(0, 0, W, H), p = data.data;
        const bg = [p[0]!, p[1]!, p[2]!]; const dist = (i: number) => Math.hypot(p[i]! - bg[0]!, p[i + 1]! - bg[1]!, p[i + 2]! - bg[2]!);
        const seen = new Uint8Array(W * H), stack: number[] = [];
        for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
        for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
        while (stack.length) {
          const k = stack.pop()!; if (seen[k]) continue; const d = dist(k * 4); if (d > 14) continue;
          seen[k] = 1; p[k * 4 + 3] = d <= 5 ? 0 : Math.round(((d - 5) / 9) * 255);
          const x = k % W, y = (k - x) / W;
          if (x > 0) stack.push(k - 1); if (x < W - 1) stack.push(k + 1); if (y > 0) stack.push(k - W); if (y < H - 1) stack.push(k + W);
        }
        ctx.putImageData(data, 0, 0); resolve(c.toDataURL('image/png'));
      } catch { resolve(src); }
    };
    img.src = src;
  });
  return cutoutPromise;
}

export function Actor({ mood, entering, greeting }: { mood: Mood; entering: boolean; greeting: boolean }) {
  const kind: SumsumKind = greeting ? 'wave' : 'talk';
  const [still, setStill] = useState(startCharacter);
  useEffect(() => { if (testMode) return; let alive = true; void cutout(startCharacter).then(u => { if (alive) setStill(u); }); return () => { alive = false; }; }, []);
  const [doc, setDoc] = useState<{ kind: SumsumKind; html: string } | null>(null);
  const [ready, setReady] = useState<SumsumKind | null>(null); // 모션 창이 다 그려져 보여 줄 준비가 된 것
  useEffect(() => {
    if (!kind || testMode) return;
    let alive = true;
    loadMotion(kind).then(html => { if (alive) setDoc({ kind, html: withMode(html, 'comfort') }); }, () => undefined);
    return () => { alive = false; };
  }, [kind]);
  const motion = kind && doc?.kind === kind ? doc : null;
  const showMotion = !!motion && ready === kind;
  return <div className={`rm-actor rm-actor--${mood}${entering ? ' rm-actor--in' : ''}${showMotion && greeting ? ' rm-actor--own' : ''}`} aria-hidden="true" data-mood={mood}>
    <span className="rm-fx rm-fx--drop rm-fx--d1"/><span className="rm-fx rm-fx--drop rm-fx--d2"/>
    <span className="rm-fx rm-fx--think">…</span><span className="rm-fx rm-fx--ask">?</span>
    <span className="rm-fx rm-fx--spark rm-fx--s1">✦</span><span className="rm-fx rm-fx--spark rm-fx--s2">✦</span>
    <div className="rm-actor__body">
      <img className="rm-actor__img" src={still} alt="" width={175} height={137} style={{ opacity: showMotion ? 0 : 1 }}/>
      {motion && <iframe key={motion.kind} title={MOTIONS[motion.kind].label} srcDoc={motion.html} scrolling="no" tabIndex={-1} className="rm-actor__motion" style={{ aspectRatio: String(MOTIONS[motion.kind].ratio), opacity: showMotion ? 1 : 0 }} onLoad={() => setReady(motion.kind)}/>}
    </div>
  </div>;
}
