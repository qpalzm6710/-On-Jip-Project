// Chip·ChipGroup (03 칩, 07 칩, 04 체감). role="radiogroup", 켜진 칩 하나에만 Tab이 멈추고 방향키로 옮긴다.
// selectOnArrow: 거르기 칩처럼 고르는 비용이 없으면 방향키로 바로 고른다. 체감처럼 고를 때마다 저장되면 false(포커스만 옮김).
import { useRef, useState, type KeyboardEvent } from 'react';

export type ChipOption<T extends string> = { value: T; label: string };

export function ChipGroup<T extends string>({ options, value, onSelect, label, labelledBy, selectOnArrow = true, disabled }: {
  options: ChipOption<T>[]; value: T | null | undefined; onSelect: (v: T) => void; label?: string; labelledBy?: string; selectOnArrow?: boolean; disabled?: boolean;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [focus, setFocus] = useState(() => Math.max(0, options.findIndex(o => o.value === value)));
  function move(n: number) {
    setFocus(n); refs.current[n]?.focus();
    if (selectOnArrow && options[n].value !== value) onSelect(options[n].value);
  }
  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const last = options.length - 1;
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % options.length
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + options.length) % options.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (next < 0) return;
    e.preventDefault(); move(next);
  }
  const current = options.findIndex(o => o.value === value);
  const tabStop = current >= 0 ? current : focus;
  return <div className="chips" role="radiogroup" aria-label={label} aria-labelledby={labelledBy}>
    {options.map((o, i) => <button key={o.value} ref={el => { refs.current[i] = el; }} type="button" role="radio" className="chip type-body"
      aria-checked={value === o.value} tabIndex={i === tabStop ? 0 : -1} disabled={disabled}
      onFocus={() => setFocus(i)} onKeyDown={e => onKey(e, i)} onClick={() => { if (value !== o.value) onSelect(o.value); }}>{o.label}</button>)}
  </div>;
}
