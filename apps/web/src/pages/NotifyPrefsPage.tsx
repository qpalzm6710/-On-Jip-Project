// /notifications: 알림 설정(D-052). 종류별 켜고 끄기, 밤에 쉬는 시간, 창문 열기를 권하는 집 안 온도.
// 위험 안내는 끌 수 없다(항상 보낸다). 기준값의 범위·추천값·제안은 모두 서버가 준다. 화면이 숫자를 정하지 않는다.
// 체감 응답으로 기준을 저절로 바꾸지 않는다. 서버가 근거와 함께 제안하면 사람이 수락해야 바뀐다.
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ListRow, ModePill } from '../components/basics';
import type { MetaOut, PreferencesOut } from '../contracts';
import { ko } from '../copy/ko';
import { degrees, koreanDate } from '../format';
import { oc } from '../onjip/connect-copy';

type Patch = Partial<{ notify_recommendation: boolean; notify_living: boolean; quiet_enabled: boolean; quiet_start: string | null; quiet_end: string | null; vent_start_c: number | null; accept_suggestion: boolean }>;
const onOff = (on: boolean) => (on ? '켜짐' : '꺼짐');

export function NotifyPrefsPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const t = oc.prefs;
  const id = useId();
  const [prefs, setPrefs] = useState<PreferencesOut>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function load() {
    setError('');
    try { setPrefs(await api<PreferencesOut>('/api/v1/preferences')); }
    catch (e) { onError(e); setError(messageOf(e)); }
  }
  useEffect(() => { void load(); }, []); // 처음 한 번
  async function save(patch: Patch, message?: string) {
    if (busy) return;
    setBusy(true); setError('');
    try { setPrefs(await api<PreferencesOut>('/api/v1/preferences', 'PATCH', patch)); setNotice(message ?? ''); }
    catch (e) { onError(e); setError(messageOf(e) || t.saveFailed); }
    finally { setBusy(false); }
  }
  async function keep() {
    if (busy) return;
    setBusy(true);
    try { await api('/api/v1/preferences/vent-suggestion/dismiss', 'POST'); await load(); }
    catch (e) { onError(e); setError(messageOf(e) || t.saveFailed); }
    finally { setBusy(false); }
  }
  const today = () => koreanDate(new Date());
  const header = <header className="dash-top">
    <Link to="/settings" className="dash-circle" aria-label={ko.common.back}><Icon name="back" size={20}/></Link>
    <h1 className="dash-top__title">{t.title}</h1><span className="dash-circle dash-circle--ghost" aria-hidden="true"/>
  </header>;
  const vent = prefs?.vent_start, suggestion = vent?.suggestion;
  const choices: number[] = [];
  if (vent) for (let v = vent.min_c; v <= vent.max_c + 1e-9; v += vent.step_c) choices.push(Math.round(v * 10) / 10);

  return <div className="v3-page has-nav dash">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main">
      {header}
      <p className="type-body text-sub">{t.lead}</p>
      {!prefs && !error && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
      {!prefs && error && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}
      {prefs && <>
        <ul className="list">
          <li><div className="list-row"><span className="list-row__text"><span className="type-body-medium">{t.safety}</span><span className="type-caption text-sub">{t.safetyText}</span></span><span className="type-caption">{onOff(true)}</span></div></li>
          <li><ListRow label={t.recommendation} value={`${onOff(prefs.notify.recommendation)} · ${t.recommendationText}`} aria-pressed={prefs.notify.recommendation} disabled={busy}
            onClick={() => void save({ notify_recommendation: !prefs.notify.recommendation }, t.changed(today(), t.recommendation, !prefs.notify.recommendation))}/></li>
          <li><ListRow label={t.living} value={`${onOff(prefs.notify.living)} · ${t.livingText}`} aria-pressed={prefs.notify.living} disabled={busy}
            onClick={() => void save({ notify_living: !prefs.notify.living }, t.changed(today(), t.living, !prefs.notify.living))}/></li>
          <li><ListRow label={t.quiet} value={prefs.quiet.enabled ? t.quietText(prefs.quiet.start, prefs.quiet.end) : onOff(false)} aria-pressed={prefs.quiet.enabled} disabled={busy}
            onClick={() => void save({ quiet_enabled: !prefs.quiet.enabled })}/></li>
        </ul>
        {prefs.quiet.enabled && <div className="gl-picker">
          <div className="gl-field"><label htmlFor={`${id}-qs`} className="gl-field__label">{t.quietStart}</label>
            <div className="gl-field__row"><input id={`${id}-qs`} type="time" value={prefs.quiet.start} disabled={busy} onChange={e => e.target.value && void save({ quiet_start: e.target.value })}/></div></div>
          <div className="gl-field"><label htmlFor={`${id}-qe`} className="gl-field__label">{t.quietEnd}</label>
            <div className="gl-field__row"><input id={`${id}-qe`} type="time" value={prefs.quiet.end} disabled={busy} onChange={e => e.target.value && void save({ quiet_end: e.target.value })}/></div></div>
        </div>}
        {vent && <section className="dash-card" aria-labelledby={`${id}-vent`}>
          <div className="dash-card__head"><h2 id={`${id}-vent`}>{t.vent}</h2></div>
          <p className="type-caption text-sub">{t.ventText(degrees(vent.recommended_c))}</p>
          <div className="tabs" role="radiogroup" aria-labelledby={`${id}-vent`}>
            {choices.map(v => <button key={v} type="button" role="radio" className="chip" aria-checked={v === vent.value_c} disabled={busy} onClick={() => void save({ vent_start_c: v === vent.recommended_c ? null : v })}>{degrees(v)}</button>)}
          </div>
          <p className="gl-hint">{t.ventRange(degrees(vent.min_c), degrees(vent.max_c))}</p>
          {suggestion && <aside className="draft-note" aria-live="polite">
            <p className="type-body-medium">{t.suggestTitle}</p>
            <p className="type-caption">{(suggestion.direction === 'lower' ? t.suggestLower : t.suggestRaise)(suggestion.window_days, degrees(suggestion.from_c), degrees(suggestion.to_c), suggestion.answers, suggestion.matching, degrees(suggestion.suggested_c))}</p>
            <div className="stack">
              <Button disabled={busy} onClick={() => void save({ vent_start_c: suggestion.suggested_c, accept_suggestion: true })}>{t.accept}</Button>
              <Button variant="secondary" disabled={busy} onClick={() => void keep()}>{t.keep}</Button>
            </div>
          </aside>}
        </section>}
        {notice && <p role="status" className="type-caption">{notice}</p>}
        {error && <p role="alert" className="status-error">{error}</p>}
      </>}
    </main>
    <BottomNav current="settings"/>
  </div>;
}
