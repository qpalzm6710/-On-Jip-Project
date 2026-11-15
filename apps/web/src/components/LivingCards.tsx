// [D-033] 생활 안내(빨래·밤·제습·결로). 4단계 권고 옆에 붙는 참고 안내다.
// 기준이 아직 현장에서 확인되지 않은 값이라 카드마다 '시범 기준'을 밝힌다. 문구는 서버가 준 그대로 쓴다.
// [D-035] 지금 할 일이 있는 카드(respondable)에는 '했어요' 버튼이 붙는다. 포인트는 없고 실천 기록만 남는다.
import { useState } from 'react';
import { api } from '../api';
import type { HomeResponse, LivingCardCode, LivingCardDoneOut } from '../contracts';
import { ko } from '../copy/ko';
import { Button } from './basics';

type Props = { home: HomeResponse; disabled?: boolean; refresh?: () => Promise<void>; onError?: (e: unknown) => void };

export function LivingCards({ home, disabled, refresh, onError }: Props) {
  const cards = home.living_cards ?? [];
  const [busy, setBusy] = useState<LivingCardCode | null>(null);
  const [notes, setNotes] = useState<Partial<Record<LivingCardCode, { text: string; error?: boolean }>>>({});
  if (cards.length === 0) return null;
  const t = ko.living;
  async function done(code: LivingCardCode) {
    if (busy) return;
    setBusy(code);
    try {
      const r = await api<LivingCardDoneOut>(`/api/v1/living-cards/${code}/done`, 'POST');
      setNotes(n => ({ ...n, [code]: { text: r.already_done ? t.doneToday : t.doneSaved } }));
      await refresh?.();
    } catch (e) { onError?.(e); setNotes(n => ({ ...n, [code]: { text: ko.common.saveFailed, error: true } })); }
    finally { setBusy(null); }
  }
  return <section className="living" aria-labelledby="living-title">
    <h2 id="living-title" className="type-heading">{t.title}</h2>
    <ul className="living__list">
      {cards.map(card => {
        const note = notes[card.code];
        return <li key={card.code} className="living__item">
          <p className="living__head">
            <span className="type-caption text-sub">{t.kind[card.kind]}</span>
            <span className="living__trial type-caption">{t.trial}</span>
          </p>
          <h3 className="type-body-medium">{card.title}</h3>
          <p className="type-body text-body">{card.message}</p>
          {card.basis.length > 0 && <p className="type-caption text-sub">{t.basis(card.basis)}</p>}
          {card.respondable && <Button variant="secondary" className="living__done" disabled={disabled || busy !== null || card.done_today} onClick={() => void done(card.code)}>
            {card.done_today ? t.doneToday : t.done}
          </Button>}
          {note && <p role={note.error ? 'alert' : 'status'} className={note.error ? 'status-error' : 'type-caption text-sub'}>{note.text}</p>}
        </li>;
      })}
    </ul>
    <p className="type-caption text-sub">{t.trialNote}</p>
  </section>;
}
