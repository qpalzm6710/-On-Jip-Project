// /home: "우리 집은 지금 어떤 상태인가요?" 한 가지 질문에 답하는 간결한 홈.
//  - 가운데: 예상 실내 온도(예측이 연결되면). 연결 전에는 바깥 기온을 크게 보이고 '예상 실내 온도는 준비 중'이라 밝힌다.
//  - 보조: 바깥 기온 · 가장 더울 때. 선택한 관심 정보는 알약 메뉴로 앞에, 나머지는 목록 줄로.
//  - 폭염 배너는 서버가 냉방·쉼터를 권고할 때만 맨 위에 나타난다. 별도 안전 화면은 없다.
// /home/now(판단 근거 상세)는 기존 HomePage가 그대로 맡는다.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { BottomNav } from '../components/BottomNav';
import { Button, DataStatus, Icon, IconLink, ModePill } from '../components/basics';
import { Sheet, SheetActions } from '../components/DifficultySheet';
import { SafetyBenefit, ShelterList } from '../components/HomeBits';
import { PushSheet, usePush } from '../components/PushSheet';
import type { HomeResponse, MetaOut, ReportOut } from '../contracts';
import { ko } from '../copy/ko';
import { clock, clockShort, degrees } from '../format';
import { headline, indoorTemp, outdoorTemp } from '../home-model';
import { oj } from '../onjip/copy';
import { heatAlert } from '../onjip/heat';
import { Mascot } from '../onjip/Mascot';
import { moodOf } from '../onjip/mood';
import { splitInfo } from '../onjip/info';
import { activePredictor, hottestHour, usableHours } from '../onjip/predict';
import { SavingGoal } from '../onjip/SavingGoal';
import { readLocal } from '../onjip/store';
import { useHome } from '../onjip/useHome';

export function OnjipHome({ meta, onError }: { meta: MetaOut; onError: (e: unknown) => void }) {
  const { home, error, loading, refresh } = useHome(onError);
  if (!home) return <div className="v3-page has-nav oj-page">
    <ModePill mode={meta.mode}/>
    <main id="main" tabIndex={-1} className="home__main">
      {loading ? <div className="oj-loading"><Mascot mood="wait" size={120}/><p role="status" className="type-body text-sub">{oj.home.loading}</p></div>
        : <DataStatus title={ko.common.serverError} text={error || ko.common.serverErrorHint}><Button variant="secondary" onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}
    </main>
    <BottomNav current="home"/>
  </div>;
  return <HomeView home={home} error={error} loading={loading} refresh={refresh}/>;
}

function HomeView({ home, error, loading, refresh }: { home: HomeResponse; error: string; loading: boolean; refresh: () => Promise<void> }) {
  const h = oj.home;
  const push = usePush();
  const [pushOpen, setPushOpen] = useState(false);
  const [heatOpen, setHeatOpen] = useState(false);
  const hours = usableHours(home);
  const hot = hottestHour(hours);
  const prediction = activePredictor({ home, hours, mode: home.mode });
  const predicted = prediction.kind === 'unavailable' ? null : prediction.points[0] ?? null;
  const out = outdoorTemp(home), inn = indoorTemp(home);
  const { title } = headline(home);
  const alert = heatAlert(home);
  const mood = moodOf(home);
  const dong = home.household.region?.eupmyeondong ?? null;
  const { picked, rest } = splitInfo(readLocal().interests);
  const local = readLocal();
  const saving = local.useMode === 'saving';
  const [report, setReport] = useState<ReportOut>();
  const [reportFailed, setReportFailed] = useState(false);
  useEffect(() => { if (saving) api<ReportOut>('/api/v1/report').then(setReport, () => setReportFailed(true)); }, [saving]);
  const wantsPersonalize = local.interests === null; // 처음 시작 흐름에서는 묻지 않으므로, 아직 안 골랐다면 한 번 가볍게 안내한다
  const wantsPush = local.notify === 'yes' && push.status === 'off';
  const hotText = hot ? `${clockShort(hot.valid_at)}` : null;

  return <div className="v3-page has-nav oj-page">
    <ModePill mode={home.mode}/>
    <main id="main" tabIndex={-1} className="home__main oj-main">
      {alert && <button type="button" className="oj-alert" onClick={() => setHeatOpen(true)} aria-haspopup="dialog">
        <Icon name="flame" size={26}/><span><b>{h.alertTitle}</b><span>{h.alertText}</span></span><Icon name="chevronRight" size={22}/>
      </button>}
      <header className="oj-head">
        <div><p className="oj-cap">{h.basedOn(clock(home.recommendation.created_at) ?? ko.evidence.noTime, dong)}</p><h1 className="oj-title">{h.title}</h1></div>
        <IconLink to="/settings" icon="user" label={ko.header.toSettings}/>
      </header>
      {error && <DataStatus kind="stale" title={ko.common.serverError} text={error}><Button variant="secondary" disabled={loading} onClick={() => void refresh()}>{ko.common.retry}</Button></DataStatus>}

      <section className="oj-hero" data-mood={mood} aria-labelledby="oj-q">
        <Mascot mood={mood} size={116} className="oj-hero__mascot"/>
        <h2 id="oj-q" className="oj-hero__q">{h.question}</h2>
        {predicted ? <>
          <p className="oj-hero__label">{h.predLabel}</p>
          <p className="oj-hero__temp">{degrees(predicted.tempC).replace('°', '')}<small>°</small></p>
          {prediction.kind === 'sample' && <p className="oj-tag">{h.predSample}</p>}
        </> : <>
          <p className="oj-hero__label">{h.outdoorNow}</p>
          <p className="oj-hero__temp">{out !== null ? degrees(out).replace('°', '') : '–'}{out !== null && <small>°</small>}</p>
          <p className="oj-hero__soon">{h.predPending}</p>
        </>}
        <p className="oj-hero__ans">{title}</p>
      </section>

      <dl className="oj-sub">
        {predicted && <div><dt>{h.outdoorShort}</dt><dd>{out !== null ? degrees(out) : ko.common.missing}</dd></div>}
        {!predicted && inn !== null && <div><dt>{h.indoorEntered}</dt><dd>{degrees(inn)}</dd></div>}
        <div><dt>{h.hottest}</dt><dd>{hotText ?? h.hottestMissing}</dd></div>
      </dl>

      {saving && <SavingGoal report={report} goal={local.savingGoalWon} failed={reportFailed}/>}

      <nav className="oj-pills" aria-label={h.menuLabel}>
        {picked.map(i => <Link key={i.key} to={`/info/${i.key}`} className="oj-pill"><Icon name={i.icon} size={20}/>{i.title}</Link>)}
      </nav>

      {wantsPersonalize && <Link to="/interests" className="oj-note"><Icon name="smile" size={20}/><span>{h.personalize}<br/><small>{h.personalizeText}</small></span><b>{h.personalizeButton}</b></Link>}

      {wantsPush && <button type="button" className="oj-note" onClick={() => setPushOpen(true)} aria-haspopup="dialog"><Icon name="bell" size={20}/><span>{h.pushCard}</span><b>{h.pushCardButton}</b></button>}

      <ul className="oj-list" aria-label={h.moreLabel}>
        {rest.map(i => <li key={i.key}><Link to={`/info/${i.key}`}><Icon name={i.icon} size={22}/><span>{i.title}</span><Icon name="chevronRight" size={18}/></Link></li>)}
      </ul>
    </main>
    {heatOpen && <HeatSheet home={home} hotText={hotText} onClose={() => setHeatOpen(false)}/>}
    {pushOpen && <PushSheet push={push} onClose={() => setPushOpen(false)}/>}
    <BottomNav current="home"/>
  </div>;
}

/** 폭염 배너를 눌렀을 때만 열리는 안내. 쉼터·제도 안내는 서버가 줄 때만 나온다. */
export function HeatSheet({ home, hotText, onClose }: { home: HomeResponse; hotText: string | null; onClose: () => void }) {
  const t = oj.heat;
  return <Sheet title={t.title} lead={headline(home).body} onClose={onClose}>
    <div className="stack-lg">
      {hotText && <p className="type-body-medium">{t.hottest(hotText)}</p>}
      <div className="stack"><p className="type-body-medium">{t.doTitle}</p><ul className="oj-bullets">{t.doList.map(x => <li key={x}>{x}</li>)}</ul></div>
      <div className="stack"><p className="type-body-medium">{t.healthTitle}</p><ul className="oj-bullets">{t.healthList.map(x => <li key={x}>{x}</li>)}</ul></div>
      <ShelterList home={home}/>
      <SafetyBenefit home={home}/>
      <p className="type-caption text-sub">{t.noAlert}</p>
      <SheetActions><Button variant="secondary" className="sheet__close" onClick={onClose}>{t.close}</Button></SheetActions>
    </div>
  </Sheet>;
}
