import { useEffect, useRef, useState } from 'react';
import { POSE_OF, type Situation } from './items';
import { STAGE, loadPoses, paintStage, stageHeight, type DecoState, type PropSet } from './paint';

/** 숨숨이 한 장면: 상황(평상시·환기·폭염·비)에 맞는 자세 그림 위에 소품을 얹어 보여 준다. 소품이 있으면 부드럽게 움직이고('움직임 줄이기' 설정이면 멈춘 모습), 상황이 바뀌면 소품이 그 상황에 맞게 다시 펼쳐진다. */
export function SumsumStage({ situation, set, label, className }: { situation: Situation; set: PropSet; label: string; className?: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const key = JSON.stringify(set);
  useEffect(() => { let a = true; void loadPoses().then(() => { if (a) setReady(true); }, () => undefined); return () => { a = false; }; }, []);
  useEffect(() => {
    const canvas = ready ? cv.current : null, ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const st: DecoState = {}, t0 = performance.now(), props = JSON.parse(key) as PropSet;
    canvas.height = stageHeight(POSE_OF[situation], props.shade ? 110 : 0); // 자세 모양에 맞춰 위아래 빈 칸을 줄인다
    const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const moving = Object.keys(props).length > 0 && !calm;
    let raf = 0;
    const draw = () => { const s = (performance.now() - t0) / 1000; paintStage(ctx, POSE_OF[situation], props, situation, calm ? 1.1 : s, calm ? 9 : s, st); if (moving) raf = requestAnimationFrame(draw); };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [ready, situation, key]);
  return <canvas ref={cv} width={STAGE.w} height={STAGE.h} style={{ display: 'block', width: '100%', height: 'auto' }} className={className} role="img" aria-label={label}/>;
}
