import { useEffect, useRef, useState } from 'react';
import { findItem, type Slot } from './items';
import { loadPoses, paintItem } from './paint';

/** 소품 하나를 작은 그림으로 보여 준다. 그 소품이 가장 잘 보이는 상황의 숨숨이에서 소품 둘레만 잘라 보인다. */
export function Miniature({ slot, id, className }: { slot: Slot; id: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const item = findItem(slot, id); if (!item) return;
    let alive = true;
    void loadPoses().then(() => { const c = ref.current; if (alive && c && c.getContext('2d') && paintItem(c, item)) setOk(true); }, () => undefined);
    return () => { alive = false; };
  }, [slot, id]);
  return <canvas ref={ref} width={200} height={200} className={`dh-mini ${ok ? 'is-ready' : ''} ${className ?? ''}`} aria-hidden="true"/>;
}
