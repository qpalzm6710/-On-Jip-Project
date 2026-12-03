// 숨숨이의 첫 등장: 방 밖(왼쪽)에서 두 발로 걸어 들어와 멈추고, 가만히 숨 쉬듯 서 있는다.
//
// 숨숨이 그림(정지 그림 한 장)을 몸통과 왼발·오른발 세 조각으로 나눠 캔버스에 그린다. 외형은 원래 그림 그대로이고, 움직임만 더한다.
//  - 발: 걸음마다 왼발과 오른발이 번갈아 앞으로 나가며 들렸다 내려온다(엉덩이 자리를 축으로 살짝 돈다).
//  - 몸통: 걸음마다 통통 튀고(걸음당 한 번), 걸음에 맞춰 좌우로 살짝 기울어지며 착지할 때 아주 조금 눌린다.
//  - 이동: 발걸음 수가 움직인 거리에 맞춰져서 미끄러지듯 가지 않는다. 도착이 가까워지면 걸음이 느려져 자연스럽게 멈춘다.
//  - 도착 뒤: 정면으로 서서 몸이 아주 미세하게 부풀었다 가라앉는 대기 모션.
// 한계: 팔은 몸통과 한 덩어리라 팔만 따로 흔들 수는 없다(몸통이 기울어질 때 함께 흔들린다). 팔을 따로 흔들려면 팔을 분리한 그림이 필요하다.
// 캔버스는 화면 주사율에 맞춰 requestAnimationFrame 으로 그린다(모바일에서도 끊김 없게 가볍게: 그림 조각은 한 번만 만들어 두고 매 프레임 그리기만 한다).
import { useEffect, useRef } from 'react';
import stillImg from '../../assets/sumsum/talk-still.webp?inline';

// 모션 파일(talk)과 같은 크기·자리로 맞추는 캔버스 좌표(640x740, 바닥 여백 24)
const W = 640, H = 740, MARGIN = 24;
const SW = 604, SH = 690; // 그림 크기
const S = (W - 2 * MARGIN) / SW; // 그림이 캔버스 폭에 맞는 배율
const X0 = (W - SW * S) / 2, Y0 = H - MARGIN - SH * S; // 그림 왼쪽 위가 놓이는 자리
// 그림 안에서 몸통과 발을 가르는 곳(픽셀 측정값)
const CUT = 603; // 이 줄부터 아래가 발
const OVERLAP = 22; // 발 조각이 몸통 밑으로 겹쳐 들어가는 높이. 몸통이 튀어도 발과 몸통 사이에 틈이 안 보이되, 너무 깊으면 돌 때 몸통 모서리가 삐져나온다
const HIP = 8; // 발이 도는 축: 몸통 바닥선보다 이만큼 위(몸통 안쪽)
const LEG = { L: { x0: 168, x1: 312, hip: 240 }, R: { x0: 318, x1: 452, hip: 385 } } as const; // 왼발·오른발 조각의 가로 범위와 엉덩이 자리
const BADGE = { x: 168, y: 404, w: 104, h: 38 }; // 가슴 명찰(그림 좌표)

/** 걸어 들어오기 전 기다리는 시간, 걷는 시간, 멈추며 자세를 잡는 시간(ms) */
export const WALK_WAIT_MS = 700;
export const WALK_DUR_MS = 3600;
const SETTLE_MS = 450;
const TRAVEL = 1.7; // 처음 자리: 상자 폭의 몇 배만큼 왼쪽 밖
const STEPS = 6; // 도착할 때까지 발걸음 수(3번 왼발 + 3번 오른발)

const easeOut = (p: number) => 1 - Math.pow(1 - p, 2.1);

function slice(img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = sw; c.height = sh;
  c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return c;
}

/** 가슴 명찰을 몸통 그림에 그려 넣는다(몸통과 함께 움직이게). */
function stampBadge(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  g.save(); g.translate(BADGE.x + BADGE.w / 2, BADGE.y + BADGE.h / 2); g.rotate(-0.1);
  g.shadowColor = 'rgba(60, 40, 10, .25)'; g.shadowBlur = 8; g.shadowOffsetY = 3;
  g.fillStyle = '#fffdf5'; g.strokeStyle = '#a9c58a'; g.lineWidth = 3.5;
  const x = -BADGE.w / 2, y = -BADGE.h / 2, r = 12;
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + BADGE.w, y, x + BADGE.w, y + BADGE.h, r); g.arcTo(x + BADGE.w, y + BADGE.h, x, y + BADGE.h, r); g.arcTo(x, y + BADGE.h, x, y, r); g.arcTo(x, y, x + BADGE.w, y, r); g.closePath(); g.fill();
  g.shadowColor = 'transparent'; g.stroke();
  g.fillStyle = '#3c5a2e'; g.font = '700 24px "Noto Sans KR", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('숨숨이', 0, 2);
  g.fillStyle = '#c9d6b6'; g.beginPath(); g.arc(0, y - 1, 5, 0, Math.PI * 2); g.fill();
  g.restore();
}

export function WalkActor({ onArrive, active = true, still = false }: { onArrive?: () => void; active?: boolean; still?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const arrive = useRef(onArrive); arrive.current = onArrive;

  useEffect(() => {
    if (!active) return;
    const canvas = cv.current, wrap = box.current; if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    let raf = 0, alive = true, arrived = false;
    const img = new Image(); img.src = stillImg;
    const resize = () => {
      const w = wrap.clientWidth || 300, dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(w * dpr * H / W);
    };
    resize(); window.addEventListener('resize', resize);
    img.decode().then(() => {
      if (!alive) return;
      const body = slice(img, 0, 0, SW, CUT); stampBadge(body);
      const legL = slice(img, LEG.L.x0, CUT - OVERLAP, LEG.L.x1 - LEG.L.x0, SH - (CUT - OVERLAP));
      const legR = slice(img, LEG.R.x0, CUT - OVERLAP, LEG.R.x1 - LEG.R.x0, SH - (CUT - OVERLAP));
      const start = performance.now();
      const frame = (now: number) => {
        if (!alive) return;
        const t = still ? WALK_DUR_MS + SETTLE_MS + (now - start) : now - start - WALK_WAIT_MS; // still: 움직임 줄이기 설정이면 걷지 않고 바로 서 있는다
        const k = canvas.width / W;
        ctx.setTransform(k, 0, 0, k, 0, 0); ctx.clearRect(0, 0, W, H);
        let x = -TRAVEL, theta = 0, amp = 1, idle = 0;
        if (t < 0) { x = -TRAVEL; amp = 0; }
        else if (t < WALK_DUR_MS) { const p = t / WALK_DUR_MS, e = easeOut(p); x = -TRAVEL * (1 - e); theta = Math.PI * STEPS * e; amp = 1 - 0.35 * p; }
        else { x = 0; theta = Math.PI * STEPS; const q = Math.min(1, (t - WALK_DUR_MS) / SETTLE_MS); amp = (1 - 0.35) * (1 - q) * (1 - q); idle = (t - WALK_DUR_MS) / 1000; if (!arrived && q >= 1) { arrived = true; arrive.current?.(); } }
        wrap.style.transform = `translateX(${x * 100}%)`;
        const sinT = Math.sin(theta);
        const bob = -Math.abs(sinT) * 6 * amp; // 걸음마다 한 번 통통(발이 땅을 디딜 때 가장 낮다)
        const tilt = sinT * 0.045 * amp;
        const squash = 1 - 0.018 * amp * (1 - Math.abs(sinT)) ; // 착지할 때 아주 조금 눌린다
        // 발: 번갈아 앞으로 나가며 든다
        const drawLeg = (layer: HTMLCanvasElement, def: typeof LEG.L | typeof LEG.R, phase: number) => {
          const swing = Math.sin(theta + phase) * 0.14 * amp; // 앞뒤로 도는 각도
          const lift = Math.max(0, Math.cos(theta + phase)) * 8 * amp; // 앞으로 나갈 때 든 높이
          const hipX = def.hip - def.x0, hipY = OVERLAP - HIP;
          ctx.save();
          ctx.translate(X0 + def.hip * S, Y0 + (CUT - HIP) * S - lift * S);
          ctx.rotate(swing);
          ctx.drawImage(layer, -hipX * S, -hipY * S, layer.width * S, layer.height * S);
          ctx.restore();
        };
        drawLeg(legL, LEG.L, 0); drawLeg(legR, LEG.R, Math.PI);
        // 몸통
        ctx.save();
        const px = X0 + 310 * S, py = Y0 + CUT * S;
        ctx.translate(px, py + bob * S);
        const breathe = 1 + 0.012 * Math.sin(idle * Math.PI * 2 / 2.6) * (1 - amp);
        ctx.rotate(tilt + 0.006 * Math.sin(idle * Math.PI * 2 / 3.4) * (1 - amp));
        ctx.scale(1, squash * breathe);
        ctx.drawImage(body, -310 * S, -CUT * S, SW * S, CUT * S);
        ctx.restore();
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    }, () => { /* 그림을 못 읽으면 그리지 않는다(바로 도착한 것으로 처리) */ if (alive && !arrived) { arrived = true; arrive.current?.(); } });
    return () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [active, still]);

  return <div className="rm-actor rm-actor--walk" aria-hidden="true" style={{ width: `${216 / 400 * 100}%`, aspectRatio: `${W} / ${H}` }}>
    <div ref={box} className="rm-actor__walkbox" style={{ transform: `translateX(${-TRAVEL * 100}%)` }}>
      <canvas ref={cv} className="rm-actor__canvas"/>
    </div>
  </div>;
}
