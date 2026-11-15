// /home: 03 홈(카드 줄) · /home/now: 04 안내 상세(HomeDetail.tsx). 둘은 같은 홈 응답과 같은 응답 저장 상태를 쓴다.
// 05(한파 시연)·06(하기 어려워요 시트)은 03의 상태다. Figma에 없는 상태(오프라인, 저장 실패, 로딩, 유효 시간 지남)도 여기서 그린다.
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, messageOf } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, IconButton, IconLink, ModePill } from '../components/basics';
import { ChipGroup } from '../components/Chip';
import { ComfortControl } from '../components/ComfortControl';
import { LivingCards } from '../components/LivingCards';
import { DifficultySheet, Sheet, SheetActions, type SheetReason } from '../components/DifficultySheet';
import { SceneCard } from '../components/SceneCard';
import type { ComfortFeeling, DemoScenarioList, HomeResponse, IndoorIn, IndoorMethod, MetaOut, Stickiness } from '../contracts';
import { ko } from '../copy/ko';
import { clock } from '../format';
import { actionHint, cardReason, categoryOf, evidenceCards, fetchedAt, headline, humidityHold, indoorLine, indoorTemp, sceneOf, secondaryAdvice, type CardCategory } from '../home-model';
import { useOnline, useResponses } from '../useResponses';
import { ConnectionStatus, ExpiredStatus, SafetyBenefit, SaveStatus, ServerNotices, ShelterList } from '../components/HomeBits';
import { DetailView } from './HomeDetail';

type ViewName = 'home' | 'now';

export function HomePage({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const view: ViewName = /\/home\/now\/?$/.test(useLocation().pathname) ? 'now' : 'home';
  const [home, setHome] = useState<HomeResponse>();
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  // 체감 저장 뒤 다시 불러와 새 안내가 나오면(규칙 v0.1) 새 화면에도 "저장했어요"를 이어 보여 준다.
  const [comfortFlash, setComfortFlash] = useState<ComfortFeeling | null>(null);
  async function refresh(afterComfort: ComfortFeeling | null = null) {
    setLoading(true); setComfortFlash(afterComfort);
    try { setHome(await api<HomeResponse>('/api/v1/home')); setLoadError(''); }
    catch (e) { setLoadError(messageOf(e)); onError(e); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []); // 처음 한 번
  if (!home) return <div className={`v3-page${view === 'home' ? ' has-nav' : ''}`}>
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main">
      {loading ? <p role="status" className="type-body text-sub">{ko.home.loading}</p>
        : <DataStatus title={ko.common.serverError} text={loadError || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main>
    {view === 'home' && <BottomNav current="home"/>}
  </div>;
  return <HomeView key={home.recommendation.recommendation_id} view={view} home={home} meta={meta} refresh={() => refresh()} onComfortSaved={f => void refresh(f)}
    comfortFlash={comfortFlash} refreshing={loading} refreshError={loadError} onError={onError}/>;
}

type ViewProps = { home: HomeResponse; meta: MetaOut; refresh: () => Promise<void>; onComfortSaved?: (f: ComfortFeeling) => void; comfortFlash?: ComfortFeeling | null; refreshing?: boolean; refreshError?: string; onError: (e: unknown) => void; view?: ViewName };

/** 03·04가 함께 쓰는 값. 응답 저장 상태는 화면을 오가도 유지된다. */
export type HomeShared = ReturnType<typeof useHomeShared>;
function useHomeShared({ home, meta, refresh, onComfortSaved, comfortFlash, refreshing, refreshError, onError }: ViewProps) {
  const r = home.recommendation;
  const online = useOnline();
  const res = useResponses(r.recommendation_id, home.my_responses, onError, onComfortSaved);
  const [sheet, setSheet] = useState(false);
  const [indoorOpen, setIndoorOpen] = useState(false);
  const [scenarios, setScenarios] = useState<DemoScenarioList>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const comfortId = useId();
  const { title, body } = headline(home);
  const actionSaved = res.status.action.saved ? ko.home.savedResponse(ko.responses[res.status.action.saved as keyof typeof ko.responses]) : null;
  const comfortSaved = res.status.comfort.saved || (comfortFlash && !res.status.comfort.error) ? ko.common.saved : null;
  return {
    home, meta, refresh, refreshing, refreshError, onError, res, online, now,
    title, body, extra: secondaryAdvice(home), hint: actionHint(home, res.saved),
    dong: home.household.region?.eupmyeondong ?? null,
    expired: Date.parse(r.valid_until) <= now,
    locked: res.busy || !online || !!res.failed,
    advice: r.outcome === 'advice', // 권고가 있을 때만 응답 버튼(QA X1-6)
    scenarioName: scenarios?.items.find(s => s.id === home.demo_scenario)?.label ?? null,
    setScenarios,
    openDifficult: () => setSheet(true),
    openIndoor: () => setIndoorOpen(true),
    comfortId,
    sheets: <>
      {sheet && <DifficultySheet action={r.action_code} initial={res.saved.action_reason ?? null} busy={res.busy} error={res.status.action.error ? ko.common.saveFailed : undefined}
        onSave={reason => void (async (x: SheetReason) => { if (await res.action('difficult', x)) setSheet(false); })(reason)} onClose={() => setSheet(false)}/>}
      {indoorOpen && <IndoorSheet home={home} disabled={!online} refresh={refresh} onError={onError} onClose={() => setIndoorOpen(false)}/>}
    </>,
    comfort: <ComfortControl value={res.saved.comfort} onSelect={f => void res.comfort(f)} disabled={res.busy || !online || !!res.failed} labelledBy={comfortId}/>,
    comfortStatus: <SaveStatus status={res.status.comfort} savedText={comfortSaved} onRetry={() => void res.retry('comfort')}/>,
    actionStatus: <SaveStatus status={res.status.action} savedText={actionSaved} onRetry={() => void res.retry('action')}/>,
  };
}

export function HomeView(props: ViewProps) {
  const v = useHomeShared(props);
  const { meta, scenarioName, setScenarios } = v;
  // 공지 알약에 시연 상황 이름을 넣으려고 목록을 한 번 읽는다. 바꾸기는 '우리 집'에 있다(deviations v3).
  useEffect(() => {
    if (scenarioName || meta.mode !== 'demo' || !meta.demo_scenarios_enabled) return;
    api<DemoScenarioList>('/api/v1/demo/scenarios').then(setScenarios, () => {});
  }, []); // 안내마다 한 번
  return <>
    {props.view === 'now' ? <DetailView v={v}/> : <MainView v={v}/>}
    {v.sheets}
  </>;
}

type Card = { key: string; category: CardCategory; node: ReactNode };

function MainView({ v }: { v: HomeShared }) {
  const { home, res } = v;
  const r = home.recommendation;
  const [filter, setFilter] = useState<'all' | CardCategory>('all');
  const [previewNote, setPreviewNote] = useState(false);
  const nowId = useId();
  const fetched = fetchedAt(home);
  const valid = r.action_code === 'CHECK_COMFORT' || v.expired ? null : clock(r.valid_until);

  const cards: Card[] = [
    { key: 'main', category: categoryOf(r.action_code), node: <Link to="/home/now" className="card-link">
      <SceneCard variant={sceneOf(r.action_code)}>
        <h1 className="type-heading">{v.title}</h1>
        <p className="type-caption">{cardReason(home)}</p>
        {valid && <p className="frost__time type-caption"><Icon name="clock" size={16}/>{ko.card.validUntil(valid)}</p>}
      </SceneCard>
    </Link> },
    ...evidenceCards(home).map(e => ({ key: e.key, category: e.category, node: <Link to="/home/now?tab=evidence" className="card-link">
      <SceneCard variant={e.missing ? 'hold' : 'keep'}>
        <p className="type-heading">{e.title}</p>
        <p className="type-caption">{e.reason}</p>
        {e.time && <p className="frost__time type-caption"><Icon name="clock" size={16}/>{e.time}</p>}
      </SceneCard>
    </Link> })),
    // 아직 없는 기능은 demo에서만 미리보기로 보인다. 눌러도 동작하지 않는다는 안내만 한다.
    ...(home.mode === 'demo' ? [{ key: 'preview', category: 'hvac' as const, node: <div className="card-link" role="button" tabIndex={0} aria-describedby={`${nowId}-preview`}
      onClick={() => setPreviewNote(true)} onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPreviewNote(true); } }}>
      <SceneCard variant="preview">
        <p className="type-heading">{ko.home.previewTitle}</p>
        <p className="type-caption">{ko.home.previewText}</p>
        <p className="frost__time type-caption"><Icon name="clock" size={16}/>{ko.home.previewTag}</p>
      </SceneCard>
    </div> }] : []),
  ];
  // Figma 05: 냉난방 안내 옆에는 미리보기(쉼터)가 바로 온다. 그 밖에는 근거 카드 뒤.
  if (cards[0].category === 'hvac' && cards[cards.length - 1].key === 'preview') cards.splice(1, 0, cards.pop()!);
  const present = (['ventilate', 'hvac', 'air'] as const).filter(c => cards.some(x => x.category === c));
  const shown = filter === 'all' ? cards : cards.filter(c => c.category === filter);

  return <div className={`v3-page has-nav${v.online ? '' : ' offline'}`}>
    <ModePill mode={home.mode} scenario={v.scenarioName}/>
    <header className="home__head">
      <div className="page-title">
        <p className="type-caption text-sub">{ko.home.basedOn(clock(r.created_at) ?? ko.evidence.noTime)}</p>
        <p className="type-title">{ko.home.title(v.dong)}</p>
      </div>
      <IconLink to="/settings" icon="user" label={ko.header.toSettings}/>
    </header>
    <main id="main" tabIndex={-1} className="home__main">
      <ConnectionStatus v={v}/>
      <IndoorPill v={v}/>
      <section className="home__now" aria-labelledby={nowId}>
        <div className="section-head">
          <h2 id={nowId} className="type-heading">{ko.home.nowTitle}</h2>
          <Link to="/home/now?tab=evidence" className="text-link type-body-medium">{ko.home.evidenceLink}</Link>
        </div>
        {present.length > 0 && <ChipGroup label={ko.home.filterLabel} value={filter} onSelect={setFilter}
          options={[{ value: 'all', label: ko.home.filters.all }, ...present.map(c => ({ value: c, label: ko.home.filters[c] }))]}/>}
        <div className="rail" role="region" aria-label={ko.home.cardsLabel} tabIndex={0}>
          {shown.map(c => <div key={c.key} className="rail__item">{c.node}</div>)}
        </div>
        <p id={`${nowId}-preview`} className={previewNote ? 'type-caption text-sub' : 'sr-only'} role="status">{previewNote ? ko.home.previewPressed : ''}</p>
        {v.extra && <p className="type-body text-body">{v.extra}</p>}
        {humidityHold(home) && <p className="type-caption text-sub">{ko.home.humidityHold}</p>}
        <ExpiredStatus v={v}/>
        {v.advice && <>
          <div className="btn-row">
            <Button aria-pressed={res.saved.action === 'done'} disabled={v.locked} onClick={() => void res.action('done')}>{ko.responses.done}</Button>
            <Button variant="secondary" aria-pressed={res.saved.action === 'difficult'} aria-haspopup="dialog" disabled={v.locked} onClick={v.openDifficult}>{ko.responses.difficult}</Button>
          </div>
          {v.actionStatus}
          {v.hint && <p className="type-caption text-sub">{v.hint}</p>}
        </>}
      </section>
      <ShelterList home={home}/>
      <SafetyBenefit home={home}/>
      <LivingCards home={home} disabled={!v.online} refresh={v.refresh} onError={v.onError}/>
      <section className="home__comfort" aria-labelledby={v.comfortId}>
        <h2 id={v.comfortId} className="type-heading">{ko.home.comfortQuestion}</h2>
        {v.comfort}
        {v.comfortStatus}
      </section>
      <footer className="home__foot">
        {fetched && <p className="type-caption text-sub">{ko.home.fetchedAt(fetched)}</p>}
        <ServerNotices home={home}/>
      </footer>
    </main>
    <BottomNav current="home"/>
  </div>;
}

/** [QA X3·C7] 집 안 온도 알약: "집 안 21° · 오후 7:05 입력" + 연필 버튼(고치기) / "집 안 온도 모름" + 연필 버튼(입력하기). */
function IndoorPill({ v }: { v: HomeShared }) {
  const known = indoorTemp(v.home) !== null;
  return <div className="indoor-pill">
    <Icon name="thermometer" size={20}/>
    <p className="type-body-medium">{indoorLine(v.home)}</p>
    <IconButton tone="dark" icon="pencil" label={known ? ko.home.indoorEdit : ko.home.indoorAdd} aria-haspopup="dialog" disabled={!v.online} onClick={v.openIndoor}/>
  </div>;
}

/** 고치기는 현재 값으로 채워 열고, 저장하면 새 관측으로 기록한다(기존 값을 덮어쓰지 않음). */
function IndoorSheet({ home, disabled, refresh, onError, onClose }: { home: HomeResponse; disabled: boolean; refresh: () => Promise<void>; onError: (e: unknown) => void; onClose: () => void }) {
  const current = indoorTemp(home);
  const currentHumidity = home.indoor?.source === 'manual' ? home.indoor.humidity_pct ?? null : null;
  const [value, setValue] = useState(current === null ? '' : String(current));
  // [D-036] 어디서 읽은 온도인가. 룸콘·에어컨 표시값이면 습도 칸을 보여 주지 않는다.
  const [method, setMethod] = useState<IndoorMethod>(home.indoor?.source === 'display' ? 'display' : 'thermometer');
  // [D-029] 습도는 온습도계가 있는 집만 적는다. 비워 두면 보내지 않는다(모르는 값을 0으로 채우지 않음).
  const [humidity, setHumidity] = useState(currentHumidity === null ? '' : String(currentHumidity));
  // [D-036] 끈적함은 선택이다. 습도를 대신하지 않는다.
  const [sticky, setSticky] = useState<Stickiness | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const inputId = useId();
  const humidityId = useId();
  const humidityHintId = useId();
  const methodId = useId();
  const stickyId = useId();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !value.trim()) return;
    setBusy(true); setError(false);
    const body: IndoorIn = { temperature_c: Number(value), method };
    if (method === 'thermometer' && humidity.trim()) body.humidity_pct = Number(humidity);
    if (sticky) body.stickiness = sticky;
    try { await api('/api/v1/indoor-observations', 'POST', body); onClose(); await refresh(); }
    catch (err) { onError(err); setError(true); setBusy(false); }
  }
  return <Sheet title={ko.home.indoorSheetTitle} lead={ko.home.indoorHint} onClose={onClose}>
    <form className="stack" onSubmit={e => void submit(e)}>
      <p id={methodId} className="type-body-medium">{ko.home.indoorMethodLabel}</p>
      <ChipGroup labelledBy={methodId} value={method} onSelect={setMethod} disabled={busy}
        options={(['thermometer', 'display'] as const).map(m => ({ value: m, label: ko.home.indoorMethods[m] }))}/>
      <label htmlFor={inputId} className="type-body-medium">{ko.home.indoorLabel}</label>
      <div className="field"><input id={inputId} type="number" inputMode="decimal" min={-10} max={50} step={0.1} required value={value} onChange={e => setValue(e.target.value)} disabled={busy}/></div>
      {method === 'thermometer' ? <>
        <label htmlFor={humidityId} className="type-body-medium">{ko.home.indoorHumidityLabel}</label>
        <div className="field"><input id={humidityId} type="number" inputMode="decimal" min={1} max={100} step={1} value={humidity} onChange={e => setHumidity(e.target.value)} disabled={busy} aria-describedby={humidityHintId}/></div>
        <p id={humidityHintId} className="type-caption">{ko.home.indoorHumidityHint}</p>
      </> : <p className="type-caption">{ko.home.indoorDisplayHint}</p>}
      <p id={stickyId} className="type-body-medium">{ko.home.indoorStickyLabel}</p>
      <ChipGroup labelledBy={stickyId} value={sticky} onSelect={setSticky} selectOnArrow={false} disabled={busy}
        options={(['dry', 'ok', 'sticky'] as const).map(s => ({ value: s, label: ko.home.indoorSticky[s] }))}/>
      {error && <p role="alert" className="status-error">{ko.common.saveFailed}</p>}
      <SheetActions>
        <Button variant="secondary" className="sheet__close" onClick={onClose}>{ko.home.indoorCancel}</Button>
        <Button type="submit" disabled={busy || !value.trim() || disabled}>{busy ? ko.common.saving : error ? ko.common.retry : ko.home.indoorSave}</Button>
      </SheetActions>
    </form>
  </Sheet>;
}
