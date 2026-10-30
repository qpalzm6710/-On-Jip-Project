// 바텀시트(06 하기 어려워요, [QA X2] 새로 등록 확인, 집 안 온도 입력, 시연 상황). 포커스를 가두고,
// ESC·닫기·바깥 누름으로 닫으며, 닫으면 연 버튼으로 포커스를 돌려준다.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ActionCode, DifficultReason } from '../contracts';
import { ko } from '../copy/ko';
import { Button, ChoiceList, type Choice } from './basics';

export function Sheet({ title, lead, onClose, children }: { title: string; lead?: string; onClose: () => void; children: ReactNode }) {
  const sheet = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    sheet.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prevOverflow; opener?.focus(); };
  }, []);
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !sheet.current) return;
    const items = [...sheet.current.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled])')]
      .filter(el => !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked && sheet.current!.querySelector(`input[name="${el.name}"]:checked`)));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  return <div className="sheet-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}>
      <span className="sheet__handle" aria-hidden="true"/>
      <div className="sheet__head">
        <h2 id={titleId} className="type-heading">{title}</h2>
        {lead && <p className="type-caption text-sub">{lead}</p>}
      </div>
      {children}
    </div>
  </div>;
}

/** 시트 맨 아래 버튼 줄: muted(닫기·취소) + 검정(저장). 좁으면 세로로 쌓는다. */
export function SheetActions({ children }: { children: ReactNode }) {
  return <div className="sheet__actions">{children}</div>;
}

export type SheetReason = DifficultReason;
const r = ko.sheet.reasons;
/** [QA X6] 행동에 맞는 사유만 보인다. 모든 목록 끝에 '다른 이유가 있어요'. */
export function reasonChoices(action: ActionCode): Choice<SheetReason>[] {
  const list: [SheetReason, string][] =
    action === 'VENTILATE' ? [['window_hard', ko.sheet.windowOpen]]
    : action === 'CLOSE_WINDOW' ? [['window_hard', ko.sheet.windowClose]]
    : action === 'USE_COOLING' ? [['no_device', r.no_device], ['device_broken', r.device_broken], ['cost_concern', r.cost_concern]]
    : action === 'USE_HEATING' ? [['heating_unavailable', r.heating_unavailable], ['cost_concern', r.cost_concern]]
    : [];
  return [...list, ['other', r.other] as [SheetReason, string]].map(([value, title]) => ({ value, title }));
}

export function DifficultySheet({ action, initial, busy, error, onSave, onClose }: { action: ActionCode; initial: SheetReason | null; busy: boolean; error?: string; onSave: (r: SheetReason) => void; onClose: () => void }) {
  const choices = reasonChoices(action);
  const [reason, setReason] = useState<SheetReason | null>(initial && choices.some(c => c.value === initial) ? initial : null);
  return <Sheet title={ko.sheet.title} lead={ko.sheet.lead} onClose={onClose}>
    <ChoiceList name="difficult-reason" legend={ko.sheet.title} choices={choices} value={reason} onChange={setReason} disabled={busy} look="outline"/>
    {error && <p className="status-error" role="alert">{error}</p>}
    <SheetActions>
      <Button variant="secondary" className="sheet__close" onClick={onClose}>{ko.sheet.close}</Button>
      <Button disabled={busy || !reason} onClick={() => reason && onSave(reason)}>{busy ? ko.common.saving : error ? ko.common.retry : ko.sheet.save}</Button>
    </SheetActions>
  </Sheet>;
}

/** [QA X2] 새로 등록 확인. 기존 가구 기록은 지우지 않는다(이 기기에서만 안 보임). */
export function NewRegistrationSheet({ onConfirm, onClose }: { onConfirm: () => void; onClose: () => void }) {
  return <Sheet title={ko.newRegistration.title} lead={ko.newRegistration.text} onClose={onClose}>
    <SheetActions>
      <Button variant="secondary" className="sheet__close" onClick={onClose}>{ko.newRegistration.cancel}</Button>
      <Button onClick={onConfirm}>{ko.newRegistration.confirm}</Button>
    </SheetActions>
  </Sheet>;
}
