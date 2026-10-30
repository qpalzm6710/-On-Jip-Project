// 04 상세 그림 카드 위 더보기 메뉴. [QA X7] 열리면 이름이 '메뉴 닫기'로 바뀌고 aria-expanded를 반영한다.
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ko } from '../copy/ko';
import { Icon } from './Icon';

export function MoreMenu() {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } return; }
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return <div className="more" ref={wrap}>
    <button ref={button} type="button" className="icon-btn icon-btn--glass" aria-label={open ? ko.header.menuClose : ko.header.menuLabel}
      aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(o => !o)}><Icon name="more" size={22}/></button>
    {open && <nav id={menuId} className="menu" aria-label={ko.header.menuLabel}>
      <Link to="/history">{ko.header.menuHistory}</Link>
      <Link to="/settings">{ko.header.menuEdit}</Link>
    </nav>}
  </div>;
}
