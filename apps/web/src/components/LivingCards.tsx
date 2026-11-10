// [D-033] 생활 안내(빨래·밤·제습·결로). 4단계 권고 옆에 붙는 참고 안내다.
// 기준이 아직 현장에서 확인되지 않은 값이라 카드마다 '시범 기준'을 밝힌다. 문구는 서버가 준 그대로 쓴다.
// [D-034] 포인트가 걸린 카드에는 '했어요' 버튼이 붙는다. 서버가 포인트를 주지 않으면(위험 구간 등) 버튼도 없다.
import { useState } from 'react';
import { Link } from 'react-router-dom';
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
  const t = ko.living, p = ko.points;
  async function done(code: LivingCardCode) {
    if (busy) return;
    setBusy(code);
    try {
      const r = await api<LivingCardDoneOut>(`/api/v1/living-cards/${code}/done`, 'POST');
      setNotes(n => ({ ...n, [code]: { text: r.points_awarded > 0 ? p.earned(r.points_awarded) : r.already_done ? p.livingDoneToday : p.capReached } }));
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
          {(card.points ?? 0) > 0 && <Button variant="secondary" className="living__done" disabled={disabled || busy !== null || card.done_today} onClick={() => void done(card.code)}>
            {card.done_today ? p.livingDoneToday : p.livingDone(card.points ?? 0)}
          </Button>}
          {note && <p role={note.error ? 'alert' : 'status'} className={note.error ? 'status-error' : 'type-caption text-sub'}>{note.text}</p>}
        </li>;
      })}
    </ul>
    <p className="type-caption text-sub">{t.trialNote}</p>
  </section>;
}

/** [D-034] 홈의 뽀송 캐시 한 줄. 서버가 요약을 주지 않으면(적립 꺼짐·위험 안내 중) 아무것도 그리지 않는다. */
export function PointsLine({ home, earned = 0 }: { home: HomeResponse; earned?: number }) {
  const s = home.points;
  if (!s) return null;
  return <p className="points-line type-body-medium">
    <span>{ko.points.homeLine(s.balance + earned, s.today_earned + earned, s.daily_cap)}</span>
    <Link to="/history" className="text-link">{ko.points.more}</Link>
  </p>;
}
