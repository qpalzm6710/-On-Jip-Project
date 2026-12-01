// [D-031] 알림 켜기·끄기. '우리 집'의 알림 줄을 누르면 열린다.
// 알림은 할 일이 바뀔 때만 오고, 하루 횟수·밤 시간 기준은 서버 설정값을 그대로 보여 준다(문구에 숫자를 따로 적지 않는다).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { PushConfigOut, PushSubscriptionOut, PushTestOut } from '../contracts';
import { ko } from '../copy/ko';
import { browserPush, PushDenied, type PushDevice } from '../push';
import { Button } from './basics';
import { Sheet, SheetActions } from './DifficultySheet';

const SUBSCRIBE_TIMEOUT_MS = 20_000;
export type PushStatus = 'loading' | 'unavailable' | 'unsupported' | 'needsInstall' | 'denied' | 'off' | 'on';
type PushState = { status: PushStatus; config?: PushConfigOut; refresh: () => Promise<void> };

/** 서버 설정과 이 기기의 상태를 합쳐 알림 상태를 정한다. 이미 켠 기기는 구독을 서버에 다시 알려 어긋남을 고친다. */
export function usePush(device: PushDevice = browserPush): PushState {
  const [status, setStatus] = useState<PushStatus>('loading');
  const [config, setConfig] = useState<PushConfigOut>();
  const refresh = useCallback(async () => {
    let loaded: PushConfigOut;
    try { loaded = await api<PushConfigOut>('/api/v1/push/config'); }
    catch { setStatus('unavailable'); return; }
    setConfig(loaded);
    if (!loaded.enabled || !loaded.public_key) { setStatus('unavailable'); return; }
    const support = device.support();
    if (support !== 'ok') { setStatus(support === 'needs-install' ? 'needsInstall' : 'unsupported'); return; }
    if (device.permission() === 'denied') { setStatus('denied'); return; }
    try {
      const current = device.permission() === 'granted' ? await device.current() : null;
      if (!current) { setStatus('off'); return; }
      await api<PushSubscriptionOut>('/api/v1/push/subscriptions', 'POST', current);
      setStatus('on');
    } catch { setStatus('off'); }
  }, [device]);
  useEffect(() => { void refresh(); }, [refresh]);
  return { status, config, refresh };
}

export function PushSheet({ push, device = browserPush, onClose }: { push: PushState; device?: PushDevice; onClose: () => void }) {
  const t = ko.push;
  const { status, config } = push;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  async function run(work: () => Promise<string>) {
    if (busy) return;
    setBusy(true); setNote(''); setError('');
    try { setNote(await work()); }
    catch (e) { setError(e instanceof PushDenied ? t.hint.denied : t.failed); }
    await push.refresh();
    setBusy(false);
  }
  const enable = () => run(async () => {
    // 브라우저의 푸시 서비스에 닿지 못하면 구독이 끝나지 않는다. 기다리다 멈춘 화면으로 두지 않는다.
    const subscription = await Promise.race([
      device.subscribe(config!.public_key!),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), SUBSCRIBE_TIMEOUT_MS)),
    ]);
    await api<PushSubscriptionOut>('/api/v1/push/subscriptions', 'POST', subscription);
    return t.enabled;
  });
  const disable = () => run(async () => {
    const endpoint = await device.unsubscribe();
    if (endpoint) await api<PushSubscriptionOut>('/api/v1/push/unsubscribe', 'POST', { endpoint });
    return t.disabled;
  });
  const test = () => run(async () => {
    const { delivered } = await api<PushTestOut>('/api/v1/push/test', 'POST');
    if (!delivered) throw new Error('not delivered');
    return t.testSent;
  });
  const hint = status === 'on' || status === 'off' || status === 'loading' ? '' : t.hint[status];
  return <Sheet title={t.sheetTitle} lead={config?.enabled ? t.lead(config.daily_cap, config.quiet_start, config.quiet_end, config.quiet_enabled ?? true) : undefined} onClose={onClose}>
    <div className="stack">
      {config?.enabled && <ul className="type-caption text-sub push-notes">
        <li>{t.safety}</li>
        <li>{t.notAlert}</li>
      </ul>}
      <p className="type-body-medium">{t.statusLine[status]}</p>
      {hint && !error && <p className="type-caption text-sub">{hint}</p>}
      {note && <p role="status" className="type-caption text-sub">{note}</p>}
      {error && <p role="alert" className="status-error">{error}</p>}
      {status === 'on' && <Button variant="secondary" disabled={busy} onClick={() => void test()}>{t.test}</Button>}
      <SheetActions>
        <Button variant="secondary" className="sheet__close" onClick={onClose}>{t.close}</Button>
        {status === 'off' && <Button disabled={busy} onClick={() => void enable()}>{busy ? t.working : t.enable}</Button>}
        {status === 'on' && <Button variant="secondary" disabled={busy} onClick={() => void disable()}>{busy ? t.working : t.disable}</Button>}
      </SheetActions>
    </div>
  </Sheet>;
}
