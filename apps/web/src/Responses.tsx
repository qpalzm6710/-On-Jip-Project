import { useRef, useState } from 'react';
import { api, messageOf } from './api';
import { actions, feelings, reasons } from './display';
import type { ActionIn, ActionOut, ActionResponse, ComfortFeeling, ComfortIn, ComfortOut, DifficultReason, MyResponses } from './contracts';
type Pending = { kind: 'action'; body: ActionIn } | { kind: 'comfort'; body: ComfortIn };
export function Responses({ id, initial, onAuth }: { id: string; initial: MyResponses; onAuth: (e: unknown) => void }) {
  const [saved, setSaved] = useState(initial);
  const [difficult, setDifficult] = useState(false);
  const [reason, setReason] = useState<DifficultReason | ''>(initial.action_reason ?? '');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [failed, setFailed] = useState<Pending | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function send(pending: Pending) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      if (pending.kind === 'action') {
        const result = await api<ActionOut>(`/api/v1/recommendations/${encodeURIComponent(id)}/actions`, 'POST', pending.body);
        setSaved(s => ({ ...s, action: result.response, action_reason: result.reason })); setDifficult(false);
      } else {
        const result = await api<ComfortOut>('/api/v1/comfort-feedback', 'POST', pending.body);
        setSaved(s => ({ ...s, comfort: result.feeling }));
      }
      setFailed(null); setNotice('✓ 저장했습니다.');
    } catch (e) { onAuth(e); setError(messageOf(e)); setFailed(pending); }
    finally { lock.current = false; setBusy(false); }
  }
  function action(response: ActionResponse) {
    void send({ kind: 'action', body: { response, reason: response === 'difficult' ? reason || null : null, idempotency_key: `${id}:action:${response}` } });
  }
  function comfort(feeling: ComfortFeeling) { void send({ kind: 'comfort', body: { feeling, recommendation_id: id, idempotency_key: `${id}:comfort:${feeling}` } }); }
  return <>
    <section aria-labelledby="action-heading"><h2 id="action-heading">이렇게 해 보셨나요?</h2><div className="choices">{Object.entries(actions).map(([key, label]) => <button key={key} disabled={busy || !!failed} aria-pressed={saved.action === key} onClick={() => key === 'difficult' ? setDifficult(true) : action(key as ActionResponse)}>{saved.action === key ? '✓ ' : ''}{label}</button>)}</div>
      {saved.action === 'difficult' && saved.action_reason && <p>저장한 사유: {reasons[saved.action_reason]}</p>}
      {difficult && <fieldset disabled={busy || !!failed}><legend>어떤 점이 어려우셨나요? (선택 사항)</legend><label>사유<select value={reason} onChange={e => setReason(e.target.value as DifficultReason | '')}><option value="">선택하지 않음</option>{Object.entries(reasons).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label><button onClick={() => action('difficult')}>하기 어려워요 저장</button><button onClick={() => setDifficult(false)}>취소</button></fieldset>}
    </section>
    <section aria-labelledby="comfort-heading"><h2 id="comfort-heading">지금 몸으로 느끼기에는 어떤가요?</h2><div className="choices">{Object.entries(feelings).map(([key, label]) => <button key={key} disabled={busy || !!failed} aria-pressed={saved.comfort === key} onClick={() => comfort(key as ComfortFeeling)}>{saved.comfort === key ? '✓ ' : ''}{label}</button>)}</div></section>
    <div aria-live="polite">{busy ? '저장 중입니다…' : notice}</div>{error && <p role="alert">저장하지 못했습니다. {error}</p>}{failed && <button disabled={busy} onClick={() => void send(failed)}>응답 저장 다시 시도</button>}
  </>;
}
