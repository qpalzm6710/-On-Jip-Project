// 위아래로 밀거나 끌어서 고르는 다이얼(아이폰 타이머·알람의 시각 고르기와 같은 모양).
// 손가락은 스크롤로, 마우스는 끌기로, 키보드는 위·아래 화살표로 고른다. 가운데 띠에 걸린 값이 선택값이다.
// 접근성: 값 하나하나가 라디오 버튼이고(눌러서 고를 수 있다), 전체는 라디오 그룹이다.
import { useEffect, useRef, useState } from 'react';

const ITEM_H = 46; // 값 한 칸의 높이(px)
const VISIBLE = 5; // 한 번에 보이는 칸 수(홀수)

export function WheelPicker({ values, value, onChange, format, labelledBy, disabled = false }: {
  values: number[]; value: number; onChange: (v: number) => void; format: (v: number) => string; labelledBy?: string; disabled?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const idxOf = (v: number) => Math.max(0, values.findIndex(x => Math.abs(x - v) < 1e-6));
  const [live, setLive] = useState(idxOf(value)); // 스크롤하는 동안 가운데에 걸린 칸
  const timer = useRef<number | undefined>(undefined);
  const drag = useRef<{ y: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const scrollToIndex = (i: number, smooth: boolean) => {
    const el = box.current; if (!el) return;
    const top = i * ITEM_H;
    if (typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' }); else el.scrollTop = top;
  };
  // 처음과 값이 밖에서 바뀔 때 해당 칸으로 맞춘다.
  useEffect(() => { const i = idxOf(value); setLive(i); scrollToIndex(i, false); }, [value, values.length]);

  const commit = (i: number) => { const v = values[i]; if (v !== undefined && Math.abs(v - value) > 1e-6) onChange(v); };
  const onScroll = () => {
    const el = box.current; if (!el) return;
    const i = Math.min(values.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM_H)));
    setLive(i);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { if (!drag.current) commit(i); }, 140); // 멈춘 뒤에 확정한다
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const step = (d: number) => { const i = Math.min(values.length - 1, Math.max(0, live + d)); setLive(i); scrollToIndex(i, true); commit(i); };
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'Home') { e.preventDefault(); step(-values.length); }
    else if (e.key === 'End') { e.preventDefault(); step(values.length); }
  };
  // 마우스로 끌기(손가락은 기본 스크롤을 쓴다)
  const onPointerDown = (e: React.PointerEvent) => {
    if (disabled || e.pointerType !== 'mouse' || !box.current) return;
    drag.current = { y: e.clientY, top: box.current.scrollTop }; setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => { if (drag.current && box.current) box.current.scrollTop = drag.current.top - (e.clientY - drag.current.y); };
  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null; setDragging(false);
    const el = box.current; if (!el) return;
    const i = Math.min(values.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM_H)));
    scrollToIndex(i, true); commit(i);
  };

  return <div className={`wheel${dragging ? ' is-drag' : ''}${disabled ? ' is-off' : ''}`} style={{ height: ITEM_H * VISIBLE }}>
    <div className="wheel__band" aria-hidden="true" style={{ height: ITEM_H }}/>
    <div ref={box} className="wheel__scroll" role="radiogroup" aria-labelledby={labelledBy} tabIndex={disabled ? -1 : 0} onKeyDown={onKey} onScroll={onScroll}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
      <div style={{ height: ITEM_H * Math.floor(VISIBLE / 2) }} aria-hidden="true"/>
      {values.map((v, i) => <button key={v} type="button" role="radio" tabIndex={-1} disabled={disabled} aria-checked={i === idxOf(value)} className={`wheel__item${i === live ? ' is-live' : ''}`} style={{ height: ITEM_H }}
        onClick={() => { setLive(i); scrollToIndex(i, true); commit(i); }}>{format(v)}</button>)}
      <div style={{ height: ITEM_H * Math.floor(VISIBLE / 2) }} aria-hidden="true"/>
    </div>
  </div>;
}
