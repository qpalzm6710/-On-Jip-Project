// /settings "우리 집" (Figma에 없음, v3 언어로 새로 만듦). 줄을 누르면 그 설정 단계로 간다.
// demo에서는 시연 상황 바꾸기, 맨 아래 새로 등록하기([QA X2] 확인 시트, 기존 가구 기록은 지우지 않음). live는 참여 코드로만 가구를 만든다.
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, ListRow, ModePill } from '../components/basics';
import { NewRegistrationSheet } from '../components/DifficultySheet';
import { PushSheet, usePush } from '../components/PushSheet';
import { ScenarioSelect } from '../components/ScenarioSelect';
import { SunlightSheet } from '../components/SunlightSheet';
import { TariffSheet, tariffSummary } from '../components/TariffSheet';
import type { AccountOut, HouseholdOut, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { regionLabel } from '../format';
import { oc } from '../onjip/connect-copy';
import { oj } from '../onjip/copy';
import { isWarmFamily, setTheme, THEMES, useTheme } from '../onjip/theme';
import { clearLocal, hasConsent, readLocal, writeLocal, type NotifyChoice } from '../onjip/store';
import { Sheet } from '../components/DifficultySheet';
import { koreanDate } from '../format';
import type { PreferencesOut } from '../contracts';
import { MyView } from './MyView';

export function SettingsPage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const navigate = useNavigate();
  const theme = useTheme();
  const [household, setHousehold] = useState<HouseholdOut>();
  const [error, setError] = useState('');
  const [confirmNew, setConfirmNew] = useState(false);
  // [D-030] 기록 탭의 '우리 집 값으로 계산하기'에서 오면 시트를 바로 연다.
  const [tariffOpen, setTariffOpen] = useState(useSearchParams()[0].get('tariff') === '1');
  const push = usePush(); // [D-031]
  const [local, setLocal] = useState(readLocal);
  // 알림 수신 선택은 서버에도 기록한다(D-050). 기록한 날짜를 확인 문구로 보여 준다.
  const [notifyNote, setNotifyNote] = useState('');
  async function setNotify(n: NotifyChoice) {
    try {
      const saved = await api<{ created_at: string }>('/api/v1/consents', 'POST', { kind: 'notify', version: local.consentVersion ?? 'unknown', agreed: n === 'yes' });
      setLocal(writeLocal({ notify: n, notifyAt: saved.created_at }));
      setNotifyNote(`${koreanDate(saved.created_at)} 알림 수신을 ${n === 'yes' ? '동의' : '철회'}하셨습니다.`);
    } catch (e) { onError(e); setError(messageOf(e)); }
  }
  const [account, setAccount] = useState<AccountOut | null>(null);
  const [removing, setRemoving] = useState(false);
  useEffect(() => { api<AccountOut>('/api/v1/account').then(setAccount, () => setAccount(null)); }, []); // 참여 코드로 들어온 가구에는 계정이 없다
  async function logout() {
    try { await api('/api/v1/logout', 'POST'); } catch { /* 이미 풀린 세션 */ }
    clearLocal(); navigate('/start', { replace: true });
  }
  const [prefs, setPrefs] = useState<PreferencesOut | null>(null); // 마이에서 환기 기준 온도·방해 금지 시간을 보여 주려고 읽는다(저장은 /notifications 화면이 한다)
  useEffect(() => { if (isWarmFamily(theme)) api<PreferencesOut>('/api/v1/preferences').then(setPrefs, () => setPrefs(null)); }, [theme]);
  const [pushOpen, setPushOpen] = useState(false);
  const [sunlightOpen, setSunlightOpen] = useState(false); // [D-038]
  async function load() {
    setError('');
    try { setHousehold(await api<HouseholdOut>('/api/v1/households/current')); }
    catch (e) { onError(e); setError(messageOf(e)); }
  }
  useEffect(() => { void load(); }, []); // 처음 한 번
  const h = household;
  return <div className="v3-page has-nav">
    <ModePill mode={h?.mode ?? meta.mode}/>
    {isWarmFamily(theme) && h ? <MyView meta={meta} household={h} account={account} local={local} prefs={prefs} theme={theme} pushSummary={ko.push.summary[push.status]} notifyNote={notifyNote}
      onToggleNotify={() => void setNotify(local.notify === 'yes' ? 'no' : 'yes')} onLogout={() => void logout()} onRemove={() => setRemoving(true)} onTariff={() => setTariffOpen(true)}
      onSunlight={() => setSunlightOpen(true)} onPush={() => setPushOpen(true)} onNewRegistration={() => setConfirmNew(true)} onError={onError}/> : (
      <main id="main" tabIndex={-1} className="page-main">
        <div className="page-title">
          <p className="type-caption text-sub">{ko.settings.lead}</p>
          <h1 className="type-title">{ko.settings.title}</h1>
        </div>
        {!h && !error && <p role="status" className="type-body text-sub">{ko.common.loading}</p>}
        {error && <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>}
        {h && <ul className="list">
          <li><ListRow label={oj.guide.label} value={oj.guide.sub} to="/guide"/></li>
          <li><ListRow label={ko.settings.dong} value={h.region ? regionLabel(h.region) : ko.setup.unknown} to="/setup?edit=1&k=dong"/></li>
          <li><ListRow label={ko.settings.cooling} value={ko.options.has_cooling[h.has_cooling]} to="/setup?edit=1&k=cooling"/></li>
          <li><ListRow label={ko.settings.housing} value={ko.options.housing_type[h.housing_type]} to="/setup?edit=1&k=housing"/></li>
          <li><ListRow label={ko.settings.electricity} value={ko.options.pays_electricity_separately[h.pays_electricity_separately ?? 'unknown']} to="/setup?edit=1&k=electricity"/></li>
          <li><ListRow label={oj.mode.settingsLabel} value={oj.mode.summary(local.useMode ?? 'comfort', local.savingGoalWon)} to="/mode"/></li>
          <li><ListRow label={oj.interests.settingsLabel} value={local.interests && local.interests.length ? oj.interests.summary(local.interests.length) : oj.interests.settingsNone} to="/interests"/></li>
          <li><ListRow label={oj.settingsExtra.built} value={`${local.builtBand ? oj.setup.built[local.builtBand] : ko.setup.unknown} · ${oj.settingsExtra.deviceOnly}`} to="/setup?edit=1&k=detail"/></li>
          <li><ListRow label={oj.settingsExtra.floor} value={`${local.floorBand ? oj.setup.floor[local.floorBand] : ko.setup.unknown} · ${oj.settingsExtra.deviceOnly}`} to="/setup?edit=1&k=detail"/></li>
          <li><ListRow label={oj.settingsExtra.notify} value={local.notify === 'yes' ? oj.settingsExtra.notifyYes : local.notify === 'no' ? oj.settingsExtra.notifyNo : oj.settingsExtra.notifyNone} onClick={() => setNotify(local.notify === 'yes' ? 'no' : 'yes')}/></li>
          <li><div className="list-row"><span className="list-row__text"><span className="type-body-medium">{oj.settingsExtra.consent}</span><span className="type-caption text-sub">{hasConsent(local) ? oj.settingsExtra.consentOn : oj.settingsExtra.consentOff}</span></span></div></li>
          <li><ListRow label={oj.settingsExtra.themeLabel} value={theme === 'dash' ? oj.settingsExtra.themeDash : theme === 'warm' ? oj.settingsExtra.themeWarm : theme === 'mono' ? oj.settingsExtra.themeMono : oj.settingsExtra.themeClassic} onClick={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!)}/></li>
          <li><ListRow label={ko.nav.history} to="/history"/></li>
          <li><ListRow label={ko.nav.benefits} to="/benefits"/></li>
          <li><ListRow label={ko.settings.tariff} value={tariffSummary(h)} onClick={() => setTariffOpen(true)} aria-haspopup="dialog"/></li>
          <li><ListRow label={ko.settings.sunlight} value={ko.sunlight.summary(h.floor ?? null, h.window_direction ? ko.sunlight.directions[h.window_direction] : null)} onClick={() => setSunlightOpen(true)} aria-haspopup="dialog"/></li>
          <li><ListRow label={ko.settings.push} value={ko.push.summary[push.status]} onClick={() => setPushOpen(true)} aria-haspopup="dialog"/></li>
          <li><ListRow label={oc.prefs.row} to="/notifications"/></li>
          {account && <>
            <li><div className="list-row"><span className="list-row__text"><span className="type-body-medium">{oc.me.title}</span><span className="type-caption text-sub">{account.login_id} · {account.email_masked ?? oc.me.noEmail}</span></span></div></li>
            <li><ListRow label={oc.me.logout} onClick={() => void logout()}/></li>
            <li><ListRow label={oc.me.remove} onClick={() => setRemoving(true)} aria-haspopup="dialog"/></li>
          </>}
          {meta.mode === 'demo' && meta.demo_scenarios_enabled && <li><ScenarioSelect variant="row" meta={meta} current={null} onChanged={async () => {}} onError={onError}/></li>}
          {/* live는 참여 코드 1개 = 가구 1곳이라 이 기기에서 새 가구를 만들지 않는다 */}
          {meta.mode === 'demo' && <li><ListRow label={ko.settings.newRegistration} onClick={() => setConfirmNew(true)} aria-haspopup="dialog"/></li>}
        </ul>}
      </main>
    )}
    {tariffOpen && h && <TariffSheet household={h} onSaved={setHousehold} onError={onError} onClose={() => setTariffOpen(false)}/>}
    {pushOpen && <PushSheet push={push} onClose={() => setPushOpen(false)}/>}
    {sunlightOpen && h && <SunlightSheet household={h} onSaved={setHousehold} onError={onError} onClose={() => setSunlightOpen(false)}/>}
    {notifyNote && !(isWarmFamily(theme) && h) && <p role="status" className="type-caption" style={{ padding: '0 20px' }}>{notifyNote}</p>}
    {removing && <RemoveAccountSheet onClose={() => setRemoving(false)} onRemoved={() => { clearLocal(); navigate('/start', { replace: true }); }}/>}
    {confirmNew && <NewRegistrationSheet onClose={() => setConfirmNew(false)} onConfirm={() => navigate('/setup?new=1')}/>}
    <BottomNav current="settings"/>
  </div>;
}

/** 탈퇴 확인(D-060). 현재 비밀번호를 다시 받고, 성공하면 계정·가구 정보·기록이 모두 지워진다. */
function RemoveAccountSheet({ onClose, onRemoved }: { onClose: () => void; onRemoved: () => void }) {
  const t = oc.me;
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove() {
    if (busy || !password) return;
    setBusy(true); setError('');
    try { await api('/api/v1/account/delete', 'POST', { password }); onRemoved(); }
    catch (e) { setError(messageOf(e)); setBusy(false); }
  }
  return <Sheet title={t.removeTitle} lead={t.removeText} onClose={onClose}>
    <div className="gl-field"><label htmlFor="remove-password" className="gl-field__label">{t.removePassword}</label>
      <div className="gl-field__row"><input id="remove-password" type="password" autoComplete="current-password" maxLength={72} value={password} onChange={e => setPassword(e.target.value)} disabled={busy}/></div></div>
    {error && <p role="alert" className="status-error">{error}</p>}
    <div className="stack"><Button disabled={busy || !password} onClick={() => void remove()}>{t.removeConfirm}</Button><Button variant="secondary" onClick={onClose}>{t.cancel}</Button></div>
  </Sheet>;
}
