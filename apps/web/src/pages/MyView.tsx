// '마이' (따뜻한 미니멀의 설정 탭): 기존 설정 화면(SettingsPage)과 같은 데이터·시트를 쓰고, 항목을 영역별 목록으로 묶어 보여 준다. 새 저장 로직을 만들지 않는다.
//  ① 내 계정 ② 나의 이용 모드 ③ 우리 집 정보 ④ 알림 및 개인화 ⑤ 계정 및 기타(+ 그 밖의 기존 설정).
//  항목을 누르면 기존 상세 화면(/setup, /mode, /notifications, /goal-reset)이나 시트로 간다. 수정 API가 없는 항목은 저장되는 것처럼 보이지 않게 '아직 연결되지 않았어요'로 표시한다.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ListRow } from '../components/basics';
import { Icon } from '../components/Icon';
import { ScenarioSelect } from '../components/ScenarioSelect';
import { SwitchRow } from '../components/Switch';
import { tariffSummary } from '../components/TariffSheet';
import type { AccountOut, HouseholdOut, MetaOut, PreferencesOut } from '../contracts';
import { ko } from '../copy/ko';
import { koreanDate, regionLabel } from '../format';
import { oc } from '../onjip/connect-copy';
import { oj } from '../onjip/copy';
import { eraLabel } from '../onjip/era';
import { modeOf, won } from '../onjip/Goal';
import { setMode, useMode, type Theme } from '../onjip/theme';
import { hasConsent, type OnjipLocal } from '../onjip/store';


function Static({ label, value, note }: { label: string; value?: string; note?: string }) {
  return <div className="list-row my-static"><span className="list-row__text"><span className="type-body-medium">{label}</span>{value && <span className="type-caption text-sub">{value}</span>}{note && <span className="type-caption my-pending">{note}</span>}</span></div>;
}
/** 화면 모드(라이트/다크). 시간대에 따라 저절로 바뀌지 않고, 여기서 고른 것이 저장된다. */
function ModeSwitch() {
  const mode = useMode();
  return <div className="my-look" role="radiogroup" aria-label="화면 모드">
    <span className="my-look__name">화면 모드</span>
    <span className="my-look__opts">
      {([['light', '라이트'], ['dark', '다크']] as const).map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={mode === id} className="my-look__btn" onClick={() => setMode(id)}>{label}</button>)}
    </span>
  </div>;
}
function Section({ id, title, summary, children }: { id: string; title: string; summary?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false); // 큰 묶음만 보이고, 누르면 자세한 항목이 펼쳐진다
  return <section className={`my-sec${open ? ' is-open' : ''}`} aria-labelledby={id}>
    <h2 className="my-sec__title"><button type="button" id={id} className="my-sec__head" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen(o => !o)}>
      <span className="my-sec__name">{title}</span>{summary && <span className="my-sec__sum" data-sum={summary} aria-hidden="true"/>}<Icon name="chevronRight" size={18} className="my-sec__chev"/>
    </button></h2>
    <ul className="list my-sec__body" id={`${id}-body`} hidden={!open}>{children}</ul>
  </section>;
}

export type MyProps = {
  meta: MetaOut; household: HouseholdOut; account: AccountOut | null; local: OnjipLocal; prefs: PreferencesOut | null; theme: Theme; pushSummary: string; notifyNote: string;
  onToggleNotify: () => void; onLogout: () => void; onRemove: () => void; onTariff: () => void; onSunlight: () => void; onPush: () => void; onNewRegistration: () => void; onError: (e: unknown) => void;
};

export function MyView(p: MyProps) {
  const t = oj.my, h = p.household, l = p.local;
  const mode = modeOf(l);
  const vent = p.prefs?.vent_start;
  const quiet = p.prefs?.quiet;
  const unknown = ko.setup.unknown;
  return <main id="main" tabIndex={-1} className="page-main my">
    <div className="page-title"><h1 className="type-title">{t.title}</h1><p className="type-caption text-sub">{t.lead}</p></div>

    <ModeSwitch/>

    {p.account && <Section id="my-acc" title={t.account}>
      <li><Static label={t.id} value={p.account.login_id}/></li>
      <li><Static label={oc.me.email} value={p.account.email_masked ?? oc.me.noEmail}/></li>
      <li><Static label={t.password} note={t.passwordPending}/></li>
      <li><Static label={t.accountEdit} note={t.notConnected}/></li>
    </Section>}

    <Section id="my-mode" title={t.mode} summary={oj.mode.summary(mode, l.savingGoalWon)}>
      <li><ListRow label={oj.mode.settingsLabel} value={oj.mode.summary(mode, l.savingGoalWon)} to="/mode"/></li>
      {mode === 'saving' && <li><ListRow label={t.goalNow} value={l.savingGoalWon !== null ? `${won(l.savingGoalWon)} · ${t.goalMonth(Number((l.goalMonth ?? '').slice(5, 7)) || new Date().getMonth() + 1)}` : oj.reportWarm.goalNone} to="/mode"/></li>}
      {mode === 'saving' && <li><ListRow label={t.goalReset} value={l.goalMonth ? t.goalMonth(Number(l.goalMonth.slice(5, 7))) : undefined} to="/goal-reset"/></li>}
      <li><p className="type-caption text-sub my-note">{mode === 'saving' ? t.modeSaving : t.modeComfort} {t.modeKeep}{mode === 'saving' ? ` ${oj.reportWarm.nextMonthNote}` : ''}</p></li>
    </Section>

    <Section id="my-home" title={t.home} summary={h.region ? regionLabel(h.region) : undefined}>
      <li><ListRow label={ko.settings.dong} value={h.region ? regionLabel(h.region) : unknown} to="/setup?edit=1&k=dong"/></li>
      <li><ListRow label={ko.settings.housing} value={ko.options.housing_type[h.housing_type]} to="/setup?edit=1&k=housing"/></li>
      <li><ListRow label={oj.settingsExtra.built} value={h.built_year ? `${h.built_year}년${h.built_era ? ` · ${eraLabel(h.built_era)}(${h.built_era})` : ''}` : h.built_era ? `${eraLabel(h.built_era)}(${h.built_era}) · 연도 미입력` : l.builtYear ? `${l.builtYear}년${l.eraCode ? ` · ${eraLabel(l.eraCode)}(${l.eraCode})` : ''}` : l.eraCode ? `${eraLabel(l.eraCode)}(${l.eraCode}) · 연도 미입력` : l.builtBand ? `${oj.setup.built[l.builtBand]} · ${oj.settingsExtra.deviceOnly}` : unknown} to="/setup?edit=1&k=built"/></li>
      <li><ListRow label={t.floor} value={ko.sunlight.summary(h.floor ?? null, null) === '정보 필요' ? `${l.floorBand ? oj.setup.floor[l.floorBand] : unknown} · ${oj.settingsExtra.deviceOnly}` : ko.sunlight.summary(h.floor ?? null, null)} onClick={p.onSunlight} aria-haspopup="dialog"/></li>
      <li><ListRow label={t.top} value={h.is_top_floor ? oj.house.top[h.is_top_floor] : l.topFloor ? `${oj.house.top[l.topFloor]} · ${oj.settingsExtra.deviceOnly}` : unknown} to="/setup?edit=1&k=floor"/></li>
      <li><ListRow label={t.windowDir} value={h.window_direction ? `${ko.sunlight.directions[h.window_direction]}향` : unknown} onClick={p.onSunlight} aria-haspopup="dialog"/></li>
      <li><ListRow label={t.windowType} value={`${l.windowType ? oj.house.windowTypes[l.windowType] : unknown} · ${oj.settingsExtra.deviceOnly}`} to="/setup?edit=1&k=window"/></li>
      <li><ListRow label={ko.settings.cooling} value={ko.options.has_cooling[h.has_cooling]} to="/setup?edit=1&k=cooling"/></li>
      <li><ListRow label={ko.settings.electricity} value={ko.options.pays_electricity_separately[h.pays_electricity_separately ?? 'unknown']} to="/setup?edit=1&k=electricity"/></li>
    </Section>

    <Section id="my-noti" title={t.noti}>
      <li><ListRow label={t.vent} value={vent ? t.ventValue(vent.value_c, vent.min_c, vent.max_c, vent.is_default) : t.prefsLoading} to="/notifications"/></li>
      <li><ListRow label={t.ventNoti} value={p.prefs ? (p.prefs.notify.recommendation ? t.on : t.off) : t.prefsLoading} to="/notifications"/></li>
      <li><Static label={t.feelNoti} value={t.feelNotiText}/></li>
      <li><Static label={oc.prefs.safety} value={t.safetyText}/></li>
      <li><ListRow label={t.quiet} value={quiet ? (quiet.enabled ? `${quiet.start} ~ ${quiet.start > quiet.end ? '다음 날 ' : ''}${quiet.end}` : t.off) : t.prefsLoading} to="/notifications"/></li>
      <li><ListRow label={t.personal} value={vent?.suggestion ? t.suggestionHas : t.suggestionNone} to="/notifications"/></li>
      <li><ListRow label={oj.interests.settingsLabel} value={l.interests && l.interests.length ? oj.interests.summary(l.interests.length) : oj.interests.settingsNone} to="/interests"/></li>
      <li><ListRow label={ko.settings.push} value={p.pushSummary} onClick={p.onPush} aria-haspopup="dialog"/></li>
    </Section>

    <Section id="my-more" title={t.more}>
      <li><Static label={oj.settingsExtra.consent} value={hasConsent(l) ? `${oj.settingsExtra.consentOn}${l.consentAt ? ` · ${koreanDate(l.consentAt)}` : ''}` : oj.settingsExtra.consentOff}/></li>
      <li><SwitchRow label={oj.settingsExtra.notify} text={l.notify === 'yes' ? oj.settingsExtra.notifyYes : l.notify === 'no' ? oj.settingsExtra.notifyNo : oj.settingsExtra.notifyNone} checked={l.notify === 'yes'} onChange={() => p.onToggleNotify()}/></li>
      {p.account && <li><ListRow label={oc.me.logout} onClick={p.onLogout}/></li>}
      {p.account && <li><ListRow label={oc.me.remove} onClick={p.onRemove} aria-haspopup="dialog"/></li>}
    </Section>
    {p.notifyNote && <p role="status" className="type-caption my-note">{p.notifyNote}</p>}

    <Section id="my-etc" title={t.etc}>
      <li><ListRow label={oj.guide.label} value={oj.guide.sub} to="/guide"/></li>
      <li><ListRow label={ko.nav.history} to="/history"/></li>
      <li><ListRow label={ko.nav.benefits} to="/benefits"/></li>
      <li><ListRow label={ko.settings.tariff} value={tariffSummary(h)} onClick={p.onTariff} aria-haspopup="dialog"/></li>
      {p.meta.mode === 'demo' && p.meta.demo_scenarios_enabled && <li><ScenarioSelect variant="row" meta={p.meta} current={null} onChanged={async () => {}} onError={p.onError}/></li>}
      {p.meta.mode === 'demo' && <li><ListRow label={ko.settings.newRegistration} onClick={p.onNewRegistration} aria-haspopup="dialog"/></li>}
    </Section>
    <p className="type-caption text-sub my-note"><Link to="/info/alerts" className="wm-link">{t.alertInfo}</Link></p>
  </main>;
}
