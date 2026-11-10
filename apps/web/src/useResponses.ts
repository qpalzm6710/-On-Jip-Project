// 실행·체감 응답 저장. 저장 중에는 모든 응답을 막고, 실패하면 같은 본문·같은 키로 다시 보낸다.
// 저장 확인·오류는 행동 응답과 체감을 따로 둔다(QA X6): 체감을 골라도 행동 응답 확인이 남는다.
import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from './api';
import type { ActionIn, ActionOut, ActionResponse, ComfortFeeling, ComfortIn, ComfortOut, DifficultReason, MyResponses } from './contracts';

export type Kind = 'action' | 'comfort';
type Pending = { kind: 'action'; body: ActionIn } | { kind: 'comfort'; body: ComfortIn };
export type KindStatus = { busy: boolean; error: string; saved: string | null; failed: Pending | null };
const idle: KindStatus = { busy: false, error: '', saved: null, failed: null };

export function useResponses(id: string, initial: MyResponses, onAuth: (e: unknown) => void, onComfortSaved?: (f: ComfortFeeling) => void) {
  const [saved, setSaved] = useState<MyResponses>(initial);
  const [status, setStatus] = useState<Record<Kind, KindStatus>>({ action: idle, comfort: idle });
  const [earned, setEarned] = useState(0); // [D-034] 이 안내의 '했어요'로 이번에 쌓인 포인트
  const lock = useRef(false); // 새 추천이면 호출 쪽에서 key로 다시 만든다
  const patch = (kind: Kind, next: Partial<KindStatus>) => setStatus(s => ({ ...s, [kind]: { ...s[kind], ...next } }));

  async function send(pending: Pending): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    patch(pending.kind, { busy: true, error: '', saved: null });
    try {
      if (pending.kind === 'action') {
        const r = await api<ActionOut>(`/api/v1/recommendations/${encodeURIComponent(id)}/actions`, 'POST', pending.body);
        setSaved(s => ({ ...s, action: r.response, action_reason: r.reason }));
        if (r.points_awarded) setEarned(r.points_awarded);
        patch('action', { busy: false, saved: r.response, failed: null });
      } else {
        const r = await api<ComfortOut>('/api/v1/comfort-feedback', 'POST', pending.body);
        setSaved(s => ({ ...s, comfort: r.feeling }));
        patch('comfort', { busy: false, saved: r.feeling, failed: null });
        onComfortSaved?.(r.feeling);
      }
      return true;
    } catch (e) { onAuth(e); patch(pending.kind, { busy: false, error: messageOf(e), failed: pending }); return false; }
    finally { lock.current = false; }
  }

  const busy = status.action.busy || status.comfort.busy;
  return {
    saved, status, busy, earned, failed: status.action.failed ?? status.comfort.failed,
    action: (response: ActionResponse, reason: DifficultReason | null = null) => send({ kind: 'action', body: { response, reason, idempotency_key: response === 'difficult' ? `${id}:action:difficult:${reason ?? 'none'}` : `${id}:action:${response}` } }),
    comfort: (feeling: ComfortFeeling) => send({ kind: 'comfort', body: { feeling, recommendation_id: id, idempotency_key: `${id}:comfort:${feeling}` } }),
    retry: (kind: Kind) => status[kind].failed ? send(status[kind].failed!) : Promise.resolve(false),
  };
}

export function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}
