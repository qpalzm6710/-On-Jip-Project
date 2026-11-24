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
import type { HouseholdOut, MetaOut } from '../contracts';
import { ko } from '../copy/ko';
import { regionLabel } from '../format';
import { oj } from '../onjip/copy';
import { setTheme, THEMES, useTheme } from '../onjip/theme';
import { CONSENT_VERSION, readLocal, writeLocal, type NotifyChoice } from '../onjip/store';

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
  const setNotify = (n: NotifyChoice) => setLocal(writeLocal({ notify: n, notifyAt: new Date().toISOString() }));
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
        <li><div className="list-row"><span className="list-row__text"><span className="type-body-medium">{oj.settingsExtra.consent}</span><span className="type-caption text-sub">{local.consentVersion === CONSENT_VERSION ? oj.settingsExtra.consentOn : oj.settingsExtra.consentOff}</span></span></div></li>
        <li><ListRow label={oj.settingsExtra.themeLabel} value={theme === 'dash' ? oj.settingsExtra.themeDash : theme === 'warm' ? oj.settingsExtra.themeWarm : oj.settingsExtra.themeClassic} onClick={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!)}/></li>
        <li><ListRow label={ko.nav.history} to="/history"/></li>
        <li><ListRow label={ko.nav.benefits} to="/benefits"/></li>
        <li><ListRow label={ko.settings.tariff} value={tariffSummary(h)} onClick={() => setTariffOpen(true)} aria-haspopup="dialog"/></li>
        <li><ListRow label={ko.settings.sunlight} value={ko.sunlight.summary(h.floor ?? null, h.window_direction ? ko.sunlight.directions[h.window_direction] : null)} onClick={() => setSunlightOpen(true)} aria-haspopup="dialog"/></li>
        <li><ListRow label={ko.settings.push} value={ko.push.summary[push.status]} onClick={() => setPushOpen(true)} aria-haspopup="dialog"/></li>
        {meta.mode === 'demo' && meta.demo_scenarios_enabled && <li><ScenarioSelect variant="row" meta={meta} current={null} onChanged={async () => {}} onError={onError}/></li>}
        {/* live는 참여 코드 1개 = 가구 1곳이라 이 기기에서 새 가구를 만들지 않는다 */}
        {meta.mode === 'demo' && <li><ListRow label={ko.settings.newRegistration} onClick={() => setConfirmNew(true)} aria-haspopup="dialog"/></li>}
      </ul>}
    </main>
    {tariffOpen && h && <TariffSheet household={h} onSaved={setHousehold} onError={onError} onClose={() => setTariffOpen(false)}/>}
    {pushOpen && <PushSheet push={push} onClose={() => setPushOpen(false)}/>}
    {sunlightOpen && h && <SunlightSheet household={h} onSaved={setHousehold} onError={onError} onClose={() => setSunlightOpen(false)}/>}
    {confirmNew && <NewRegistrationSheet onClose={() => setConfirmNew(false)} onConfirm={() => navigate('/setup?new=1')}/>}
    <BottomNav current="settings"/>
  </div>;
}
