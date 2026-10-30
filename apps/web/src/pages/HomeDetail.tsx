// /home/now: 04 안내 상세. 큰 그림 카드 + 탭(안내 / 판단 근거 / 기록, ?tab=) + 아래 고정 응답 버튼.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, messageOf } from '../api';
import { MoreMenu } from '../components/AppHeader';
import { Button, DataStatus, EvidenceGroup, EvidenceRow, Icon, IconLink, ModePill, StatItem } from '../components/basics';
import { CompareBar } from '../components/CompareBar';
import { HistoryRows, toEntries, type Entry } from '../components/HistoryList';
import { SceneCard } from '../components/SceneCard';
import type { HistoryResponse } from '../contracts';
import { ko } from '../copy/ko';
import { clock, clockBare, degrees } from '../format';
import { dataStatuses, evidenceGroups, evidenceSummary, fetchedAt, indoorTemp, outdoorTemp, rulerNote, sceneOf } from '../home-model';
import { ConnectionStatus, ExpiredStatus, ServerNotices } from '../components/HomeBits';
import type { HomeShared } from './HomePage';

const TABS = ['guide', 'evidence', 'history'] as const;
type Tab = typeof TABS[number];

export function DetailView({ v }: { v: HomeShared }) {
  const { home, res } = v;
  const r = home.recommendation;
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find(t => t === params.get('tab')) ?? 'guide';
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const base = useId();
  function select(t: Tab, focus = false) {
    setParams(t === 'guide' ? {} : { tab: t }, { replace: true });
    if (focus) tabRefs.current[TABS.indexOf(t)]?.focus();
  }
  function onKey(e: KeyboardEvent, i: number) {
    const n = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i - 1 + TABS.length) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (n < 0) return;
    e.preventDefault(); select(TABS[n], true);
  }

  return <div className={`v3-page detail${v.advice ? ' has-bar' : ''}${v.online ? '' : ' offline'}`}>
    <main id="main" tabIndex={-1} className="detail__main">
      <SceneCard size="hero" variant={sceneOf(r.action_code)} top={<>
        <IconLink to="/home" icon="back" label={ko.detail.back} tone="glass"/>
        <ModePill mode={home.mode} scenario={v.scenarioName} tone="glass"/>
        <MoreMenu/>
      </>}>
        <h1 className="type-heading">{v.title}</h1>
        <p className="type-caption">{ko.home.detailMeta(v.dong, clock(r.created_at) ?? ko.evidence.noTime)}</p>
      </SceneCard>
      <div className="detail__body">
        <ConnectionStatus v={v}/>
        <div className="tabs" role="tablist" aria-label={ko.detail.tabsLabel}>
          {TABS.map((t, i) => <button key={t} ref={el => { tabRefs.current[i] = el; }} id={`${base}-${t}`} type="button" role="tab" className="tab"
            aria-selected={tab === t} aria-controls={`${base}-${t}-panel`} tabIndex={tab === t ? 0 : -1}
            onClick={() => select(t)} onKeyDown={e => onKey(e, i)}>
            <span className={tab === t ? 'type-subhead' : 'type-body'}>{ko.detail.tabs[t]}</span>
            <span className="tab__dot" aria-hidden="true"/>
          </button>)}
        </div>
        <section id={`${base}-${tab}-panel`} role="tabpanel" aria-labelledby={`${base}-${tab}`} tabIndex={0} className="tab-panel">
          {tab === 'guide' && <GuidePanel v={v}/>}
          {tab === 'evidence' && <EvidencePanel v={v}/>}
          {tab === 'history' && <HistoryPanel v={v}/>}
        </section>
      </div>
    </main>
    {v.advice && <div className="action-bar">
      {v.actionStatus}
      <div className="action-bar__row">
        <Button variant="secondary" className="action-bar__difficult" aria-pressed={res.saved.action === 'difficult'} aria-haspopup="dialog" disabled={v.locked} onClick={v.openDifficult}>{ko.detail.difficultShort}</Button>
        <Button aria-pressed={res.saved.action === 'done'} disabled={v.locked} onClick={() => void res.action('done')}>{ko.responses.done}<Icon name="arrow" size={18}/></Button>
      </div>
      <Button variant="text" aria-pressed={res.saved.action === 'later'} disabled={v.locked} onClick={() => void res.action('later')}>{ko.detail.later}</Button>
    </div>}
  </div>;
}

function GuidePanel({ v }: { v: HomeShared }) {
  const { home } = v;
  const r = home.recommendation;
  const outdoor = outdoorTemp(home), indoor = indoorTemp(home);
  const note = rulerNote(home);
  const valid = clockBare(r.valid_until); // Figma 04 "8:20까지". 오전·오후는 그림 카드의 기준 시각에 있다
  const fetched = fetchedAt(home);
  return <div className="stack-lg">
    <ul className="stats" aria-label={ko.detail.statsLabel}>
      {r.action_code !== 'CHECK_COMFORT' && valid && <StatItem icon="clock">{ko.detail.validStat(valid)}</StatItem>}
      <StatItem icon="cloud">{outdoor === null ? ko.detail.outdoorMissing : ko.detail.outdoorStat(degrees(outdoor))}</StatItem>
      <StatItem icon="house">{indoor === null ? ko.detail.indoorMissing : ko.detail.indoorStat(degrees(indoor))}</StatItem>
    </ul>
    <div className="stack">
      <p className="type-body text-body">{v.body}</p>
      {v.extra && <p className="type-body text-body">{v.extra}</p>}
      {note && <p className="type-body text-body">{note}</p>}
    </div>
    {outdoor !== null ? <div className="compare-box"><CompareBar outdoor={outdoor} indoor={indoor}/></div>
      : <p className="type-caption text-sub">{ko.detail.outdoorRulerMissing}</p>}
    <ExpiredStatus v={v}/>
    <section className="stack" aria-labelledby={v.comfortId}>
      <h2 id={v.comfortId} className="type-body-medium">{ko.home.comfortQuestion}</h2>
      {v.comfort}
      {v.comfortStatus}
    </section>
    {v.advice && v.hint && <p className="type-caption text-sub">{v.hint}</p>}
    {fetched && <p className="type-caption text-sub">{ko.home.fetchedAt(fetched)}</p>}
  </div>;
}

function EvidencePanel({ v }: { v: HomeShared }) {
  const { home } = v;
  return <div className="stack-lg">
    <p className="type-caption text-sub">{evidenceSummary(home)}</p>
    {dataStatuses(home).map(s => <DataStatus key={s.title} kind={s.kind} title={s.title} text={s.text}/>)}
    {evidenceGroups(home).map((g, i) => <EvidenceGroup key={i} source={g.source}>{g.rows.map(row => <EvidenceRow key={row.key} label={row.label} value={row.value} muted={row.muted} flag={row.flag}/>)}</EvidenceGroup>)}
    <p className="type-caption text-sub">{ko.home.evidenceNote}</p>
    <ServerNotices home={home}/>
  </div>;
}

/** 이 안내에 남긴 응답만 07 목록 형태로 */
function HistoryPanel({ v }: { v: HomeShared }) {
  const id = v.home.recommendation.recommendation_id;
  const [entries, setEntries] = useState<Entry[]>();
  const [error, setError] = useState('');
  async function load() {
    setError('');
    try {
      const data = await api<HistoryResponse>('/api/v1/history');
      setEntries(toEntries(data.items).filter(e => e.recommendationId === id));
    } catch (e) { v.onError(e); setError(messageOf(e)); }
  }
  // 응답을 저장하면 다시 읽는다
  useEffect(() => { void load(); }, [id, v.res.saved.action, v.res.saved.comfort]);
  if (error) return <DataStatus title={ko.common.serverError} text={error}><Button variant="secondary" onClick={() => void load()}>{ko.common.retry}</Button></DataStatus>;
  if (!entries) return <p role="status" className="type-body text-sub">{ko.common.loading}</p>;
  return entries.length ? <HistoryRows entries={entries}/> : <p className="type-body text-sub">{ko.detail.historyEmpty}</p>;
}
