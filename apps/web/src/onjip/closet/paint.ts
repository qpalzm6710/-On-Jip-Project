// 숨숨이 자세 그림을 읽어 두고, 그 위에 상황별 소품을 얹어 그리는 도우미(꾸미기 화면·출석 화면·소품 작은 그림이 쓴다).
// 자세 그림은 그대로 쓰고(바꾸지 않는다), 소품 그리기는 props.ts 가 맡는다.
// 커튼 자세(열기 차단)는 정지 그림 파일이 없어서, 홈에서 쓰는 커튼 모션을 숨은 창에서 첫 장면 한 컷만 그려 쓴다.
import clearImg from '../../assets/closet/clear.webp?inline';
import meltImg from '../../assets/closet/melt.webp?inline';
import fanImg from '../../assets/closet/fan.webp?inline';
import windowImg from '../../assets/closet/window.webp?inline';
import noinfoImg from '../../assets/closet/noinfo.webp?inline';
import rainImg from '../../assets/closet/rain.webp?inline';
import { loadMotion, withMode } from '../sumsumKind';
import { POSE_OF, type Item, type PoseId, type Situation, type Slot } from './items';
import { decorate } from './props';

const IMGS: Record<Exclude<PoseId, 'curtain'>, string> = { clear: clearImg, melt: meltImg, fan: fanImg, window: windowImg, noinfo: noinfoImg, rain: rainImg };
type PoseSrc = { src: CanvasImageSource; w: number; h: number };
const loaded: Partial<Record<PoseId, PoseSrc>> = {};
export const PAD = 124; // 자세 그림 위에 둔 빈 칸(소품이 솟을 자리)
export const STAGE = { w: 604, h: 830 };
export type PropSet = Partial<Record<Slot, string>>;
export type DecoState = { keep?: boolean; A?: unknown; c?: HTMLCanvasElement };

/** 커튼 모션의 첫 장면(말풍선이 나오기 전)을 한 컷 그려서, 글자 둘레의 빈 칸을 잘라 낸 그림으로 돌려준다. */
function stillFromMotion(html: string): Promise<PoseSrc> {
  return new Promise((res, rej) => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
    f.style.cssText = 'position:fixed;left:-9999px;top:0;width:640px;height:800px;border:0;visibility:hidden';
    f.srcdoc = html; document.body.appendChild(f);
    let tries = 0;
    const done = (fn: () => void) => { window.setTimeout(() => f.remove(), 0); fn(); };
    const tick = () => {
      type Clip = { W: number; H: number; draw: (c: CanvasRenderingContext2D, t: number) => void };
      const clip = (f.contentWindow as unknown as { sumsum?: { clip?: Clip } } | null)?.sumsum?.clip;
      if (clip) {
        try {
          const c = document.createElement('canvas'); c.width = clip.W; c.height = clip.H;
          const x = c.getContext('2d'); if (!x) throw new Error('no 2d');
          clip.draw(x, .4);
          const d = x.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, x1 = 0, y0 = c.height, y1 = 0;
          for (let q = 0; q < d.length; q += 4) if (d[q + 3] > 24) { const p = q / 4, px = p % c.width, py = (p - px) / c.width; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
          if (x1 <= x0 || y1 <= y0) throw new Error('empty');
          const w = x1 - x0 + 1, h = y1 - y0 + 1, out = document.createElement('canvas'); out.width = w; out.height = h;
          out.getContext('2d')!.drawImage(c, x0, y0, w, h, 0, 0, w, h);
          done(() => res({ src: out, w, h }));
        } catch (e) { done(() => rej(e as Error)); }
        return;
      }
      if (++tries > 120) { done(() => rej(new Error('curtain still'))); return; }
      window.setTimeout(tick, 50);
    };
    tick();
  });
}

let loading: Promise<void> | null = null;
/** 자세 그림을 모두 읽어 둔다(한 번만). 커튼 자세를 못 만들면 기본 자세 그림으로 대신한다. */
export function loadPoses(): Promise<void> {
  if (loading) return loading;
  const imgs = (Object.keys(IMGS) as (keyof typeof IMGS)[]).map(id => new Promise<void>((res, rej) => { const im = new Image(); im.onload = () => { loaded[id] = { src: im, w: im.naturalWidth, h: im.naturalHeight }; res(); }; im.onerror = () => rej(new Error('pose ' + id)); im.src = IMGS[id]; }));
  loading = Promise.all(imgs).then(async () => {
    try { loaded.curtain = await stillFromMotion(withMode(await loadMotion('curtain'), 'comfort')); } catch { loaded.curtain = loaded.clear; }
  });
  loading.catch(() => { loading = null; });
  return loading;
}

/** 이 자세에 맞는 무대 높이. 가로로 긴 자세(녹아내림·창가)는 위아래 빈 칸을 줄여, 같은 너비에서 숨숨이가 더 크게 보인다. */
export function stageHeight(pose: PoseId, extra = 0): number {
  const p = loaded[pose]; if (!p) return STAGE.h;
  const k = Math.min(STAGE.w * .96 / p.w, STAGE.h * .96 / (p.h + PAD));
  return Math.min(STAGE.h, Math.round(k * (p.h + PAD) + 24 + extra)); // extra = 위로 더 필요한 칸(파라솔 위로 올라가는 해 자리)
}
/** 무대(캔버스)에 자세를 가운데·아래로 맞춰 그리고, 그 상황의 소품을 얹는다. 아직 못 읽었으면 false. t = 흐르는 시간(초), age = 이 상황이 시작된 뒤 지난 시간(초). */
export function paintStage(ctx: CanvasRenderingContext2D, pose: PoseId, set: PropSet, sit: Situation, t = 0, age = 9, st: DecoState = {}): boolean {
  const p = loaded[pose]; if (!p) return false;
  const H = ctx.canvas.height, k = Math.min(STAGE.w * .96 / p.w, STAGE.h * .96 / (p.h + PAD)), dw = p.w * k, dh = p.h * k;
  ctx.clearRect(0, 0, STAGE.w, H);
  ctx.drawImage(p.src, (STAGE.w - dw) / 2, H - dh - 10, dw, dh);
  decorate(ctx, STAGE.w, H, set, sit, t, age, st);
  return true;
}

/** 소품 하나의 작은 그림: 그 소품이 가장 잘 보이는 상황의 숨숨이에 소품을 얹고, 소품 둘레만 잘라 낸다. 그림 파일을 아직 못 읽었으면 false. */
export function paintItem(canvas: HTMLCanvasElement, item: Pick<Item, 'slot' | 'id' | 'when'>): boolean {
  const ctx = canvas.getContext('2d'); if (!ctx) return false;
  const sit = item.when[0] ?? 'normal', p = loaded[POSE_OF[sit]]; if (!p) return false;
  const big = document.createElement('canvas'); big.width = p.w; big.height = p.h + PAD;
  const bx = big.getContext('2d'); if (!bx) return false;
  bx.drawImage(p.src, 0, PAD);
  const spots = decorate(bx, big.width, big.height, { [item.slot]: item.id }, sit, 1.1, 9, {}) as Record<string, { x: number; y: number; r: number }> | null;
  const sp = spots?.[item.id] ?? { x: big.width / 2, y: big.height / 2, r: big.width * .25 };
  const s = Math.max(40, sp.r * 2), sx = Math.max(0, Math.min(big.width - s, sp.x - s / 2)), sy = Math.max(0, Math.min(big.height - s, sp.y - s / 2));
  ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.save();
  ctx.beginPath(); ctx.roundRect(0, 0, canvas.width, canvas.height, canvas.width * .22); ctx.clip();
  ctx.fillStyle = '#f2efe1'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(big, sx, sy, s, s, 0, 0, canvas.width, canvas.height); ctx.restore();
  return true;
}
