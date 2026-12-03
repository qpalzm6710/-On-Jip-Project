// /notifications: 알림 설정(D-052). 종류별 켜고 끄기(아침 옷차림 알림 포함, F-013), 방해 금지 시간(D-078), 창문 열기를 권하는 집 안 온도.
// 위험 안내는 끌 수 없다(항상 보낸다). 기준값의 범위·추천값·제안은 모두 서버가 준다. 화면이 숫자를 정하지 않는다.
// 체감 응답으로 기준을 저절로 바꾸지 않는다. 서버가 근거와 함께 제안하면 사람이 수락해야 바뀐다.
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, ModePill } from '../components/basics';
import { SwitchRow } from '../components/Switch';
import { WheelPicker } from '../components/WheelPicker';
import { readLocal, writeLocal, type NotifyChoice } from '../onjip/store';
import { oj } from '../onjip/copy';
import type { MetaOut, PreferencesOut } from '../contracts';
import { ko } from '../copy/ko';
import { degrees, koreanDate } from '../format';
import { oc } from '../onjip/connect-copy';

type Patch = Partial<{ notify_recommendation: boolean; notify_outfit: boolean; quiet_enabled: boolean; quiet_start: string | null; quiet_end: string | null; vent_start_c: number | null; accept_suggestion: boolean }>;
const onOff = (on: boolean) => (on ? '켜짐' : '꺼짐');
/** 서버 응답이 알림 설정 모양이 아니면(예: 잘못된 응답) 값을 지어내지 않고 오류로 다룬다. */
function checked(p: PreferencesOut): PreferencesOut {
  if (!p || typeof p !== 'object' || !p.notify || !p.quiet) throw new Error('알림 설정을 읽지 못했어요.');
  return p;
}

export function NotifyPrefsPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const t = oc.prefs;
  const id = useId();
  // 가입 흐름의 마지막 단계(/notifications?first=1): 같은 설정을 보여 주고 하단 메뉴 없이 '홈으로 시작하기'로 끝낸다.
  const first = useSearchParams()[0].get('first') === '1';
  const navigate = useNavigate();
  const [prefs, setPrefs] = useState<PreferencesOut>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  // D-078: 방해 금지 시각은 고르는 동안 화면에만 두고 '시간 저장'으로 한 번에 보낸다.
  // (고를 때마다 저장하면 휴대폰 시각 선택기를 돌리는 도중에 저장이 끼어든다.)
  const [quietDraft, setQuietDraft] = useState<{ start: string; end: string }>();
  useEffect(() => { if (prefs) setQuietDraft({ start: prefs.quiet.start, end: prefs.quiet.end }); }, [prefs?.quiet.start, prefs?.quiet.end]);

  async function load() {
    setError('');
    try { setPrefs(checked(await api<PreferencesOut>('/api/v1/preferences'))); }
    catch (e) { onError(e); setError(messageOf(e)); }
  }
  useEffect(() => { void load(); }, []); // 처음 한 번
  async function save(patch: Patch, message?: string) {
    if (busy) return;
    setBusy(true); setError('');
    try { setPrefs(checked(await api<PreferencesOut>('/api/v1/preferences', 'PATCH', patch))); setNotice(message ?? ''); }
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
  // 알림 받기(수신 동의): 서버에 기록하고(POST /api/v1/consents) 성공했을 때만 켜진 것으로 보인다. 종류별 설정·방해 금지 시간·환기 기준 온도는 아래에서 한꺼번에 정한다.
  const [consent, setConsent] = useState<NotifyChoice | null>(readLocal().notify);
  const on = consent === 'yes';
  async function setReceive(next: boolean) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const saved = await api<{ created_at: string }>('/api/v1/consents', 'POST', { kind: 'notify', version: readLocal().consentVersion ?? 'unknown', agreed: next });
      writeLocal({ notify: next ? 'yes' : 'no', notifyAt: saved.created_at }); setConsent(next ? 'yes' : 'no');
      setNotice(t.receiveChanged(koreanDate(saved.created_at), next));
    } catch (e) { onError(e); setError(messageOf(e) || t.saveFailed); }
    finally { setBusy(false); }
  }
  const today = () => koreanDate(new Date());
  const header = <header className="dash-top">
    {first ? <span className="dash-circle dash-circle--ghost" aria-hidden="true"/> : <Link to="/settings" className="dash-circle" aria-label={ko.common.back}><Icon name="back" size={20}/></Link>}
    <h1 className="dash-top__title">{t.title}</h1><span className="dash-circle dash-circle--ghost" aria-hidden="true"/>
  </header>;
  const vent = prefs?.vent_start, suggestion = vent?.suggestion;
  const choices: number[] = [];
  if (vent) for (let v = vent.min_c; v <= vent.max_c + 1e-9; v += vent.step_c) choices.push(Math.round(v * 10) / 10);

  return <div className={`v3-page${first ? '' : ' has-nav'} dash`}>
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main dash__main">
      {header}
      <p className="type-body text-sub plan-hint">{first ? t.firstLead : t.lead}</p>
      <div className="sw-list"><SwitchRow label={oj.notify.master} text={oj.notify.masterText} checked={on} onChange={next => void setReceive(next)} disabled={busy}/></div>
      {consent === null && <p className="type-caption text-sub">{t.receiveUnset}</p>}
      {!prefs && !error && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
      {!prefs && error && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}
      {prefs && <>
        <div className="sw-list">
          <SwitchRow label={t.safety} text={t.safetyText} checked onChange={() => undefined} disabled/>
          <SwitchRow label={t.recommendation} text={t.recommendationText} checked={prefs.notify.recommendation} disabled={busy || !on}
            onChange={next => void save({ notify_recommendation: next }, t.changed(today(), t.recommendation, next))}/>
          {/* F-013: 아침 옷차림 알림. 서버가 쓸 수 있다고 알려 줄 때만 보인다(시간대도 서버 값). 기본은 꺼짐 */}
          {prefs.outfit_push && <SwitchRow label={t.outfit} text={t.outfitText(prefs.outfit_push.window_start, prefs.outfit_push.window_end)} checked={prefs.notify.outfit === true} disabled={busy || !on}
            onChange={next => void save({ notify_outfit: next }, t.changed(today(), t.outfit, next))}/>}
          <SwitchRow label={t.quiet} text={prefs.quiet.enabled ? t.quietText(prefs.quiet.start, prefs.quiet.end) : onOff(false)} checked={prefs.quiet.enabled} disabled={busy || !on}
            onChange={next => void save({ quiet_enabled: next })}/>
        </div>
        {prefs.quiet.enabled && quietDraft && <div className="gl-picker">
          <div className="gl-field"><label htmlFor={`${id}-qs`} className="gl-field__label">{t.quietStart}</label>
            <div className="gl-field__row"><input id={`${id}-qs`} type="time" step={600} value={quietDraft.start} disabled={busy || !on} onChange={e => e.target.value && setQuietDraft({ ...quietDraft, start: e.target.value })}/></div></div>
          <div className="gl-field"><label htmlFor={`${id}-qe`} className="gl-field__label">{t.quietEnd}</label>
            <div className="gl-field__row"><input id={`${id}-qe`} type="time" step={600} value={quietDraft.end} disabled={busy || !on} onChange={e => e.target.value && setQuietDraft({ ...quietDraft, end: e.target.value })}/></div></div>
          {quietDraft.start === quietDraft.end && <p role="alert" className="gl-hint">{t.quietSame}</p>}
          {(quietDraft.start !== prefs.quiet.start || quietDraft.end !== prefs.quiet.end) && quietDraft.start !== quietDraft.end &&
            <Button disabled={busy} onClick={() => void save({ quiet_start: quietDraft.start, quiet_end: quietDraft.end }, t.quietSaved(quietDraft.start, quietDraft.end))}>{t.quietSave}</Button>}
          <p className="gl-hint plan-hint">{t.quietDefault(prefs.quiet.default_start, prefs.quiet.default_end)}{t.quietSafety}</p>
          {!prefs.quiet.is_default && <Button variant="secondary" disabled={busy || !on}
            onClick={() => void save({ quiet_start: null, quiet_end: null }, t.quietSaved(prefs.quiet.default_start, prefs.quiet.default_end))}>{t.quietReset}</Button>}
        </div>}
        {vent && <section className="dash-card" aria-labelledby={`${id}-vent`}>
          <div className="dash-card__head"><h2 id={`${id}-vent`}>{t.vent}</h2></div>
          <WheelPicker values={choices} value={vent.value_c} format={degrees} labelledBy={`${id}-vent`} disabled={busy} onChange={v => void save({ vent_start_c: v === vent.recommended_c ? null : v })}/>
          <p className="type-caption text-sub">{t.ventText(degrees(vent.recommended_c))}</p>
          <p className="gl-hint gl-hint--lines">{t.ventRange(degrees(vent.min_c), degrees(vent.max_c))}</p>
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
      {first && <div className="stack"><p className="type-caption text-sub">{t.firstNote}</p><Button onClick={() => { writeLocal({ prefsPending: false }); navigate('/home', { replace: true }); }}>{t.firstDone}</Button></div>}
    </main>
    {!first && <BottomNav current="settings"/>}
  </div>;
}
