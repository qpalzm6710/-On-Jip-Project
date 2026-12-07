// D-094 여름 하루 체험: 시연 서버의 홈에서 여름날 하루를 장면으로 넘겨 보고, 장면마다 알림을 받아 본다.
// 서버가 demo 이고 장면 바꾸기를 허용할 때만 나온다(meta). live 에는 나오지 않고, 서버에도 이 길이 없다.
// 장면의 값·판단·알림 문구는 전부 서버가 정한다. 이 화면은 장면을 고르고, 서버가 돌려준 문구를 그대로 보여 줄 뿐이다.
// 알림을 받을 수 없는 기기(알림을 켜지 않았거나, 홈 화면에 추가하지 않은 아이폰)에는 같은 문구를 '알림 미리보기'로 보여 준다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, sampleApi } from '../api';
import type { PushStatus } from '../components/PushSheet';
import type { DemoNotifyOut, DemoScenario, DemoScenarioList, MetaOut } from '../contracts';
import { oj } from './copy';

/** 안내가 바뀐 것을 먼저 보고 나서 알림이 오도록 두는 간격. 시험이 줄여 쓸 수 있게 객체에 둔다. */
export const demoDayTiming = { notifyDelayMs: 3500 };

type Notice =
  | { state: 'idle' | 'waiting' | 'none' | 'failed' }
  | { state: 'sent' | 'already' | 'preview'; title: string; body: string };
export type DemoDayState = { enabled: boolean; busy: DemoScenario | null; notice: Notice; choose: (scenario: DemoScenario) => Promise<void> };

function noticeOf(r: DemoNotifyOut): Notice {
  if (r.kind === 'none' || !r.title) return { state: 'none' };
  const text = { title: r.title, body: r.body ?? '' };
  if (r.already_sent) return { state: 'already', ...text };
  return { state: (r.delivered ?? 0) > 0 ? 'sent' : 'preview', ...text };
}

/** 홈 화면(WarmHome)에 둔다. 권고가 바뀌면 그 아래 화면이 새로 그려지므로, 진행 상태는 그 위에서 들고 있어야 한다. */
export function useDemoDay(meta: MetaOut, refresh: () => Promise<void>, onError: (e: unknown) => void): DemoDayState {
  // 가입 직후 '서비스 이용 가이드'의 예시 화면에서는 숨긴다(그 화면은 서버에 아무것도 보내지 않는다).
  const enabled = meta.mode === 'demo' && meta.demo_scenarios_enabled && !sampleApi();
  const [busy, setBusy] = useState<DemoScenario | null>(null);
  const [notice, setNotice] = useState<Notice>({ state: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const turn = useRef(0); // 장면을 연달아 누르면 마지막 것만 알린다
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const choose = useCallback(async (scenario: DemoScenario) => {
    const mine = ++turn.current;
    clearTimeout(timer.current);
    setBusy(scenario); setNotice({ state: 'idle' });
    try {
      await api<DemoScenarioList>('/api/v1/demo/scenario', 'PUT', { scenario });
      await refresh();
    } catch (e) {
      if (mine === turn.current && alive.current) { setBusy(null); setNotice({ state: 'failed' }); }
      onError(e);
      return;
    }
    if (mine !== turn.current) return;
    if (alive.current) { setBusy(null); setNotice({ state: 'waiting' }); }
    // 다른 화면으로 옮겨 가도 알림은 보낸다(방금 누른 장면의 알림이다).
    timer.current = setTimeout(() => {
      void api<DemoNotifyOut>('/api/v1/demo/notify', 'POST')
        .then(noticeOf, (): Notice => ({ state: 'failed' }))
        .then(next => { if (mine === turn.current && alive.current) setNotice(next); });
    }, demoDayTiming.notifyDelayMs);
  }, [refresh, onError]);
  return { enabled, busy, notice, choose };
}

export function DemoDay({ day, current, pushStatus, onPush }: { day: DemoDayState; current: DemoScenario | null; pushStatus: PushStatus; onPush: () => void }) {
  const t = oj.demoDay;
  if (!day.enabled) return null;
  const n = day.notice;
  const line = day.busy ? t.changing : n.state === 'waiting' ? t.waiting : n.state === 'sent' ? t.sent : n.state === 'already' ? t.already : n.state === 'none' ? t.none : n.state === 'failed' ? t.failed : '';
  return <section className="wm-sec wm-day" aria-labelledby="wm-day-t">
    <h2 id="wm-day-t" className="wm-sec__title">{t.title}<span className="wm-tag">{t.tag}</span></h2>
    <p className="wm-note wm-day__lead">{t.lead}</p>
    <ol className="wm-day__steps">
      {t.steps.map((s, i) => <li key={s.id}>
        <button type="button" className="wm-day__step" aria-pressed={s.id === current} disabled={day.busy !== null} onClick={() => void day.choose(s.id)}>
          <span>{i + 1}. {s.when}</span><b>{s.what}</b>
        </button>
      </li>)}
    </ol>
    <div role="status" className="wm-day__status">
      {line && <p className="wm-day__line">{line}</p>}
      {(n.state === 'sent' || n.state === 'already') && !day.busy && <p className="wm-day__sent">{n.title}</p>}
      {n.state === 'preview' && !day.busy && <div className="wm-day__preview">
        <p className="wm-day__k">{t.previewLabel}</p>
        <div className="wm-day__noti"><span>{t.appName}</span><b>{n.title}</b><p>{n.body}</p></div>
        <p className="wm-note">{t.previewWhy}</p>
        {(pushStatus === 'off' || pushStatus === 'needsInstall') && <button type="button" className="wm-link" aria-haspopup="dialog" onClick={onPush}>{pushStatus === 'off' ? t.turnOn : t.howTo}</button>}
      </div>}
    </div>
    <p className="wm-note wm-day__clock">{t.clockNote}</p>
  </section>;
}
